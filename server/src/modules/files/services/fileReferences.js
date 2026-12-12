// Every record that points at an uploaded file, area by area, for the
// missing-file count (scripts/countMissingFiles.js). Read-only.
import DailyReport from "../../daily-reports/models/DailyReport.js";
import Employee from "../../employees/models/Employee.js";
import CompanyDocument from "../../organization/models/CompanyDocument.js";
import Policy from "../../policies/models/Policy.js";
import TaskAssignment from "../../tasks/models/TaskAssignment.js";
import { EMPLOYEE_AREA } from "../../../shared/storage/fileStore.js";

const live = (list) => (list || []).filter((item) => !item?.removedAt);

export const FILE_SOURCES = Object.freeze([
  {
    key: "employeePhotos",
    label: "Employee profile photos",
    model: () => Employee,
    filter: { "profilePicture.filename": { $nin: [null, ""] } },
    projection: { "profilePicture.filename": 1 },
    refs: (doc) => (doc.profilePicture?.filename ? [{ area: EMPLOYEE_AREA, name: doc.profilePicture.filename }] : []),
  },
  {
    key: "employeeDocuments",
    label: "Employee documents",
    model: () => Employee,
    filter: { "documents.0": { $exists: true } },
    projection: { "documents.filename": 1 },
    refs: (doc) => (doc.documents || []).filter((d) => d?.filename).map((d) => ({ area: EMPLOYEE_AREA, name: d.filename })),
  },
  {
    key: "dailyReportFiles",
    label: "Daily report attachments",
    model: () => DailyReport,
    filter: { "attachments.0": { $exists: true } },
    projection: { "attachments.storedName": 1, "attachments.removedAt": 1 },
    refs: (doc) => live(doc.attachments).filter((a) => a.storedName).map((a) => ({ area: "dar-attachments", name: a.storedName })),
  },
  {
    key: "taskFiles",
    label: "Task attachments",
    model: () => TaskAssignment,
    filter: { "attachments.0": { $exists: true } },
    projection: { "attachments.storedName": 1, "attachments.removedAt": 1 },
    refs: (doc) => live(doc.attachments).filter((a) => a.storedName).map((a) => ({ area: "task-attachments", name: a.storedName })),
  },
  {
    key: "companyDocuments",
    label: "Company documents",
    model: () => CompanyDocument,
    filter: { "file.storedName": { $nin: [null, ""] } },
    projection: { "file.storedName": 1 },
    refs: (doc) => (doc.file?.storedName ? [{ area: "company-documents", name: doc.file.storedName }] : []),
  },
  {
    key: "policyFiles",
    label: "Policy PDFs (all versions)",
    model: () => Policy,
    filter: { $or: [{ "attachment.filePath": { $nin: [null, ""] } }, { "versions.attachment.filePath": { $nin: [null, ""] } }] },
    projection: { "attachment.filePath": 1, "versions.attachment.filePath": 1 },
    refs: (doc) => {
      const names = new Set([doc.attachment?.filePath, ...(doc.versions || []).map((v) => v.attachment?.filePath)].filter(Boolean));
      return [...names].map((name) => ({ area: "policies", name }));
    },
  },
]);

// { key, label, records, files, missing } per source; records = records
// with at least one file, records missing = those with one or more gone.
export const countMissingFiles = async (store, { sources = FILE_SOURCES } = {}) => {
  const rows = [];
  for (const source of sources) {
    const row = { key: source.key, label: source.label, records: 0, files: 0, missing: 0, recordsMissing: 0 };
    const cursor = source.model().find(source.filter, source.projection).lean().cursor();
    for await (const doc of cursor) {
      const refs = source.refs(doc);
      if (!refs.length) continue;
      row.records += 1;
      let gone = 0;
      for (const ref of refs) {
        row.files += 1;
        if (!(await store.exists(ref.area, ref.name))) gone += 1;
      }
      row.missing += gone;
      if (gone) row.recordsMissing += 1;
    }
    rows.push(row);
  }
  return rows;
};

// Copies every file from one store to another (skipping files already
// there), within the target's budget. dryRun: count only.
export const copyStoredFiles = async ({ from, to, budgetBytes, dryRun = true }) => {
  const result = { files: 0, bytes: 0, copied: 0, copiedBytes: 0, skipped: 0, refused: 0 };
  let { bytes: used } = await to.usage();
  for await (const file of from.list()) {
    result.files += 1;
    result.bytes += file.size;
    if (await to.exists(file.area, file.name)) {
      result.skipped += 1;
      continue;
    }
    if (used + file.size > budgetBytes) {
      result.refused += 1;
      continue;
    }
    if (!dryRun) {
      const found = await from.open(file.area, file.name);
      if (!found) continue;
      await to.save(file.area, file.name, found.stream, {});
    }
    used += file.size;
    result.copied += 1;
    result.copiedBytes += file.size;
  }
  return result;
};
