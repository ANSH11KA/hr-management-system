// Education, certifications, the resume, emergency contacts, previous
// employment and references (shared/validation/employeeBackground.js has
// the lists and the checks).
//
// Stored: education in Employee.education (with level, marks type, roll
// number, stream, from year and the certificate document); the rest
// (education not applicable, certifications, contacts, fresher, employers,
// references) as one JSON value encrypted with EMPLOYEE_DATA_KEY in
// Employee.backgroundData. The resume is one document of type "Resume":
// a new one replaces the old (its file is removed from the file store). Records
// saved before keep emergencyContact / previousEmployment, read as the
// first contact / one employer until the background is saved (which
// clears them).
//
// Who: HR (employee.update) reads and changes everything; the employee
// reads their own and changes only their emergency contacts and their
// resume (HR is told, without the details). Managers see none of it.
// Nothing here logs a value.
import mongoose from "mongoose";

import Employee from "../models/Employee.js";
import { checkBackground, normaliseBackground } from "../../../shared/validation/employeeBackground.js";
import { decrypt, encrypt } from "../utils/employeeEncryption.js";
import { todayStr } from "../../../shared/utils/time.js";
import { findUsersWithPermission } from "../../users/services/permissionService.js";
import { notify } from "../../notifications/services/notify.js";
import { employeeName } from "./audienceEmployees.js";
import { logger } from "../../../shared/utils/logger.js";
import { EMPLOYEE_AREA, removeStoredFile } from "../../../shared/storage/fileStore.js";

const fail = (statusCode, message, extra = {}) => Object.assign(new Error(message), { statusCode, ...extra });

export const DOCUMENT_TYPE_FOR = Object.freeze({ certificate: "Qualification Certificate", experienceLetter: "Experience Letter", certification: "Certification" });
export const RESUME_TYPE = "Resume";
// Files that belong to these sections: never shown to a manager.
export const PRIVATE_DOCUMENT_TYPES = Object.freeze([...Object.values(DOCUMENT_TYPE_FOR), RESUME_TYPE]);

// The current resume: the latest "Resume" document (records may hold
// older ones uploaded before; a new resume removes them).
export const resumeOf = (documents = []) => {
  const latest = documents.filter((d) => d.documentType === RESUME_TYPE).sort((a, b) => new Date(b.uploadedAt || 0) - new Date(a.uploadedAt || 0))[0];
  return latest ? { _id: String(latest._id), originalName: latest.originalName, mimeType: latest.mimeType, size: latest.size, uploadedAt: latest.uploadedAt } : null;
};

const dateKey = (value) => (value instanceof Date ? value.toISOString().slice(0, 10) : value ? String(value).slice(0, 10) : "");

const readBlob = (encrypted) => {
  if (!encrypted) return null;
  try {
    const parsed = JSON.parse(decrypt(encrypted));
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    throw fail(500, "The stored background couldn't be read.");
  }
};

// The four sections for display and the form. Older records: the single
// emergency contact and previous employer, marked legacy.
export const backgroundOf = (employee) => {
  const blob = readBlob(employee.backgroundData);
  const education = (employee.education || []).map((q) => ({
    _id: q._id,
    level: q.level || "",
    course: q.qualification || "",
    specialization: q.specialization || "",
    institution: q.institution || "",
    boardOrUniversity: q.boardOrUniversity || "",
    passingYear: q.passingYear ?? null,
    marksType: q.marksType || "",
    marks: q.marks === "" || q.marks === undefined || q.marks === null ? null : Number.isFinite(Number(q.marks)) ? Number(q.marks) : null,
    marksText: q.marks && !Number.isFinite(Number(q.marks)) ? String(q.marks) : "",
    rollNumber: q.rollNumber || "",
    stream: q.stream || "",
    fromYear: q.fromYear ?? null,
    certificate: q.certificate ? String(q.certificate) : null,
  }));
  if (blob) return { educationNotApplicable: blob.educationNotApplicable === true, education, certifications: blob.certifications || [], emergencyContacts: blob.emergencyContacts || [], isFresher: blob.isFresher === true, employmentHistory: blob.employmentHistory || [], references: blob.references || [], legacy: false };
  const old = employee.emergencyContact || {};
  const prev = employee.previousEmployment || {};
  return {
    educationNotApplicable: false,
    education,
    certifications: [],
    emergencyContacts: old.name || old.phone ? [{ name: old.name || "", relation: "", relationOther: "", phone: old.phone || "", email: "", address: "" }] : [],
    isFresher: false,
    employmentHistory: prev.companyName ? [{ company: prev.companyName, designation: prev.designation || "", fromDate: "", toDate: "", reasonForLeaving: "", experienceLetter: null, experienceYears: prev.experienceYears || 0 }] : [],
    references: [],
    legacy: Boolean(old.name || old.phone || prev.companyName),
  };
};

// The documents linked from entries must be this employee's.
const assertOwnDocuments = (background, documents = []) => {
  const own = new Set(documents.map((d) => String(d._id)));
  const bad = [
    ...background.education.map((q, i) => [q.certificate, `education.${i}.certificate`]),
    ...background.employmentHistory.map((e, i) => [e.experienceLetter, `employmentHistory.${i}.experienceLetter`]),
    ...(background.certifications || []).map((c, i) => [c.file, `certifications.${i}.file`]),
  ].filter(([id]) => id && !own.has(String(id)));
  if (bad.length) throw fail(400, "A linked file isn't one of this employee's documents.", { fields: Object.fromEntries(bad.map(([, p]) => [`background.${p}`, "Upload the file again."])) });
};

// Stored values from a checked background (education rows and the blob).
export const storedFrom = (background) => ({
  education: background.education.map((q) => ({
    level: q.level,
    qualification: q.course,
    specialization: q.specialization,
    institution: q.institution,
    boardOrUniversity: q.boardOrUniversity,
    passingYear: q.passingYear ?? undefined,
    marksType: q.marksType || "",
    marks: q.marks === null || q.marks === undefined ? "" : String(q.marks),
    rollNumber: q.rollNumber,
    stream: q.stream || "",
    fromYear: q.fromYear ?? undefined,
    certificate: q.certificate ? new mongoose.Types.ObjectId(q.certificate) : null,
  })),
  backgroundData: encrypt(JSON.stringify({ educationNotApplicable: background.educationNotApplicable === true, certifications: background.certifications || [], emergencyContacts: background.emergencyContacts, isFresher: background.isFresher, employmentHistory: background.employmentHistory, references: background.references })),
});

// Checks a background for an employee; throws 400 with { fields } keyed
// like the form ("background.<path>"; the error handler sends fields).
export const checkedBackground = (input, { dob = "", ownPhone = "", today = todayStr(), parts } = {}) => {
  const errors = checkBackground(input || {}, { today, dob, ownPhone, ...(parts ? { parts } : {}) });
  if (Object.keys(errors).length) {
    const prefixed = Object.fromEntries(Object.entries(errors).map(([path, message]) => [`background.${path}`, message]));
    throw fail(400, Object.values(errors)[0], { fields: prefixed });
  }
  return normaliseBackground(input || {});
};

const loadFor = async (id) => {
  if (!mongoose.isValidObjectId(id)) throw fail(400, "Invalid employee ID.");
  const employee = await Employee.findById(id).select("+backgroundData education emergencyContact previousEmployment documents personal.dateOfBirth personal.firstName personal.lastName phone user employeeId").populate("user", "name").lean();
  if (!employee) throw fail(404, "Employee not found.");
  return employee;
};

// GET: HR, or the employee themselves.
export const getBackground = async (id, { orgScope, viewerEmployeeId }) => {
  const isSelf = viewerEmployeeId && String(viewerEmployeeId) === String(id);
  if (!orgScope && !isSelf) throw fail(403, "Only HR and the employee can see these details.");
  const employee = await loadFor(id);
  const documents = (employee.documents || [])
    .filter((d) => Object.values(DOCUMENT_TYPE_FOR).includes(d.documentType))
    .map((d) => ({ _id: d._id, documentType: d.documentType, originalName: d.originalName, uploadedAt: d.uploadedAt }));
  return {
    background: backgroundOf(employee),
    documents,
    resume: resumeOf(employee.documents || []),
    canEdit: Boolean(orgScope),
    canEditContacts: Boolean(orgScope || isSelf),
    canEditResume: Boolean(orgScope || isSelf),
  };
};

// PUT by HR: every section.
export const saveBackground = async (id, body, user) => {
  const employee = await loadFor(id);
  const background = checkedBackground(body?.background ?? body, { dob: dateKey(employee.personal?.dateOfBirth), ownPhone: employee.phone || "" });
  assertOwnDocuments(background, employee.documents);
  const stored = storedFrom(background);
  await Employee.updateOne(
    { _id: employee._id },
    {
      $set: { ...stored, "emergencyContact.name": "", "emergencyContact.relationship": "", "emergencyContact.phone": "", "emergencyContact.alternatePhone": "", "previousEmployment.companyName": "", "previousEmployment.designation": "", "previousEmployment.experienceYears": 0 },
      $push: { "verification.audit": { $each: [{ field: "background", action: "updated", source: "hr", at: new Date(), by: user?._id || null }], $slice: -200 } },
    }
  );
  return getBackground(id, { orgScope: true });
};

// PUT by the employee: emergency contacts only; HR is told who changed
// them (not the details).
export const saveOwnContacts = async (employeeId, body, user) => {
  const employee = await loadFor(employeeId);
  const checked = checkedBackground({ emergencyContacts: body?.emergencyContacts }, { dob: dateKey(employee.personal?.dateOfBirth), ownPhone: employee.phone || "", parts: ["emergency"] });
  // The other sections stay exactly as stored. A record saved before
  // keeps its previous employer (moved into the background).
  const blob = readBlob(employee.backgroundData);
  const current = backgroundOf(employee);
  const keep = blob || { isFresher: false, employmentHistory: current.employmentHistory.map((e) => ({ company: e.company, designation: e.designation, fromDate: "", toDate: "", reasonForLeaving: "", experienceLetter: null })), references: [] };
  const data = encrypt(JSON.stringify({ educationNotApplicable: keep.educationNotApplicable === true, certifications: keep.certifications || [], emergencyContacts: checked.emergencyContacts, isFresher: keep.isFresher === true, employmentHistory: keep.employmentHistory || [], references: keep.references || [] }));
  await Employee.updateOne(
    { _id: employee._id },
    {
      $set: { backgroundData: data, "emergencyContact.name": "", "emergencyContact.relationship": "", "emergencyContact.phone": "", "emergencyContact.alternatePhone": "", ...(blob ? {} : { "previousEmployment.companyName": "", "previousEmployment.designation": "", "previousEmployment.experienceYears": 0 }) },
      $push: { "verification.audit": { $each: [{ field: "background.emergencyContacts", action: "updated", source: "employee", at: new Date(), by: user?._id || null }], $slice: -200 } },
    }
  );
  await tellHr(employee, user, { title: "Emergency contacts updated", what: "updated their emergency contacts" });
  return getBackground(employeeId, { orgScope: false, viewerEmployeeId: employeeId });
};

// Tells HR (employee.update holders, not the person who did it) that an
// employee changed something of their own; never the details. Best
// effort: the change is saved whether or not the notice goes out.
const tellHr = async (employee, user, { title, what }) => {
  try {
    const name = employeeName(employee);
    const hr = (await findUsersWithPermission("employee.update")).filter((u) => String(u) !== String(user?._id));
    await notify(
      hr.map((recipient) => ({
        recipientRole: "user",
        recipient,
        type: "EMPLOYEE_CONTACTS_UPDATED",
        title,
        message: `${name} (${employee.employeeId}) ${what}.`,
        link: "/employees",
      }))
    );
  } catch (error) {
    logger.warn("Employee change notice not sent", { employeeId: String(employee._id), error: { name: error?.name } });
  }
};

// HR uploads a certificate or experience letter for an employee; returns
// the document to link from an entry (saved with the background).
export const addBackgroundDocument = async (id, { file, kind }, metadataOf) => {
  if (!DOCUMENT_TYPE_FOR[kind]) throw fail(400, "Say whether it is a certificate, a certification or an experience letter.");
  if (!file) throw fail(400, "Choose a file.");
  if (!mongoose.isValidObjectId(id)) throw fail(400, "Invalid employee ID.");
  const doc = { _id: new mongoose.Types.ObjectId(), ...metadataOf(file, DOCUMENT_TYPE_FOR[kind]) };
  const out = await Employee.updateOne({ _id: id }, { $push: { documents: doc } });
  if (!out.matchedCount) throw fail(404, "Employee not found.");
  return { document: { _id: doc._id, documentType: doc.documentType, originalName: doc.originalName, uploadedAt: new Date() } };
};

// --------------------------------------------------
// The resume: one current file
// --------------------------------------------------

// Replaces the resume (HR, or the employee themselves: self). Any earlier
// resume documents and their files are removed: only the latest is kept.
export const replaceResume = async (id, file, metadataOf, user, { self = false } = {}) => {
  if (!file) throw fail(400, "Choose the resume file (PDF or image).");
  if (!mongoose.isValidObjectId(id)) throw fail(400, "Invalid employee ID.");
  const employee = await Employee.findById(id).select("documents employeeId personal.firstName personal.lastName user").populate("user", "name").lean();
  if (!employee) throw fail(404, "Employee not found.");
  const old = (employee.documents || []).filter((d) => d.documentType === RESUME_TYPE);
  const doc = { _id: new mongoose.Types.ObjectId(), ...metadataOf(file, RESUME_TYPE), uploadedAt: new Date() };
  await Employee.updateOne(
    { _id: employee._id },
    {
      $push: { documents: doc, "verification.audit": { $each: [{ field: "resume", action: old.length ? "replaced" : "added", source: self ? "employee" : "hr", at: new Date(), by: user?._id || null }], $slice: -200 } },
    }
  );
  if (old.length) {
    await Employee.updateOne({ _id: employee._id }, { $pull: { documents: { _id: { $in: old.map((d) => d._id) } } } });
    for (const d of old) await removeStoredFile(EMPLOYEE_AREA, d.filename);
  }
  if (self) await tellHr(employee, user, { title: "Resume updated", what: "uploaded a new resume" });
  return { resume: resumeOf([doc]) };
};

// Removes the resume (every "Resume" document and its file).
export const removeResume = async (id, user, { self = false } = {}) => {
  if (!mongoose.isValidObjectId(id)) throw fail(400, "Invalid employee ID.");
  const employee = await Employee.findById(id).select("documents employeeId personal.firstName personal.lastName user").populate("user", "name").lean();
  if (!employee) throw fail(404, "Employee not found.");
  const old = (employee.documents || []).filter((d) => d.documentType === RESUME_TYPE);
  if (!old.length) throw fail(404, "There is no resume to remove.");
  await Employee.updateOne(
    { _id: employee._id },
    {
      $pull: { documents: { _id: { $in: old.map((d) => d._id) } } },
      $push: { "verification.audit": { $each: [{ field: "resume", action: "removed", source: self ? "employee" : "hr", at: new Date(), by: user?._id || null }], $slice: -200 } },
    }
  );
  for (const d of old) await removeStoredFile(EMPLOYEE_AREA, d.filename);
  if (self) await tellHr(employee, user, { title: "Resume removed", what: "removed their resume" });
  return { resume: null };
};

// The employee's own resume file, to open it (GET /employees/me/resume).
export const ownResumeFile = async (id) => {
  const employee = await Employee.findById(id).select("documents").lean();
  const current = (employee?.documents || []).filter((d) => d.documentType === RESUME_TYPE).sort((a, b) => new Date(b.uploadedAt || 0) - new Date(a.uploadedAt || 0))[0];
  if (!current) throw fail(404, "There is no resume on file.");
  return { area: EMPLOYEE_AREA, name: current.filename, contentType: current.mimeType, downloadName: current.originalName || "resume" };
};
