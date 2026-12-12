// Education, emergency contacts, previous employment and references
// (shared/validation/employeeBackground.js has the lists and the checks).
//
// Stored: education in Employee.education (with level, marks type, roll
// number and the certificate document); the rest as one JSON value
// encrypted with EMPLOYEE_DATA_KEY in Employee.backgroundData. Records
// saved before keep emergencyContact / previousEmployment, read as the
// first contact / one employer until the background is saved (which
// clears them).
//
// Who: HR (employee.update) reads and changes everything; the employee
// reads their own and changes only their emergency contacts (HR is told,
// without the details). Managers see none of it. Nothing here logs a
// value.
import mongoose from "mongoose";

import Employee from "../models/Employee.js";
import { checkBackground, normaliseBackground } from "../../../shared/validation/employeeBackground.js";
import { decrypt, encrypt } from "../utils/employeeEncryption.js";
import { todayStr } from "../../../shared/utils/time.js";
import { findUsersWithPermission } from "../../users/services/permissionService.js";
import { notify } from "../../notifications/services/notify.js";
import { employeeName } from "./audienceEmployees.js";
import { logger } from "../../../shared/utils/logger.js";

const fail = (statusCode, message, extra = {}) => Object.assign(new Error(message), { statusCode, ...extra });

export const DOCUMENT_TYPE_FOR = Object.freeze({ certificate: "Qualification Certificate", experienceLetter: "Experience Letter" });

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
    certificate: q.certificate ? String(q.certificate) : null,
  }));
  if (blob) return { education, emergencyContacts: blob.emergencyContacts || [], isFresher: blob.isFresher === true, employmentHistory: blob.employmentHistory || [], references: blob.references || [], legacy: false };
  const old = employee.emergencyContact || {};
  const prev = employee.previousEmployment || {};
  return {
    education,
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
    certificate: q.certificate ? new mongoose.Types.ObjectId(q.certificate) : null,
  })),
  backgroundData: encrypt(JSON.stringify({ emergencyContacts: background.emergencyContacts, isFresher: background.isFresher, employmentHistory: background.employmentHistory, references: background.references })),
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
  return { background: backgroundOf(employee), documents, canEdit: Boolean(orgScope), canEditContacts: Boolean(orgScope || isSelf) };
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
  const data = encrypt(JSON.stringify({ emergencyContacts: checked.emergencyContacts, isFresher: keep.isFresher === true, employmentHistory: keep.employmentHistory || [], references: keep.references || [] }));
  await Employee.updateOne(
    { _id: employee._id },
    {
      $set: { backgroundData: data, "emergencyContact.name": "", "emergencyContact.relationship": "", "emergencyContact.phone": "", "emergencyContact.alternatePhone": "", ...(blob ? {} : { "previousEmployment.companyName": "", "previousEmployment.designation": "", "previousEmployment.experienceYears": 0 }) },
      $push: { "verification.audit": { $each: [{ field: "background.emergencyContacts", action: "updated", source: "employee", at: new Date(), by: user?._id || null }], $slice: -200 } },
    }
  );
  // Best effort: the change is saved whether or not the notice goes out.
  try {
    const name = employeeName(employee);
    const hr = (await findUsersWithPermission("employee.update")).filter((u) => String(u) !== String(user?._id));
    await notify(
      hr.map((recipient) => ({
        recipientRole: "user",
        recipient,
        type: "EMPLOYEE_CONTACTS_UPDATED",
        title: "Emergency contacts updated",
        message: `${name} (${employee.employeeId}) updated their emergency contacts.`,
        link: "/employees",
      }))
    );
  } catch (error) {
    logger.warn("Emergency contacts notice not sent", { employeeId: String(employee._id), error: { name: error?.name, message: error?.message } });
  }
  return getBackground(employeeId, { orgScope: false, viewerEmployeeId: employeeId });
};

// HR uploads a certificate or experience letter for an employee; returns
// the document to link from an entry (saved with the background).
export const addBackgroundDocument = async (id, { file, kind }, metadataOf) => {
  if (!DOCUMENT_TYPE_FOR[kind]) throw fail(400, "Say whether it is a certificate or an experience letter.");
  if (!file) throw fail(400, "Choose a file.");
  if (!mongoose.isValidObjectId(id)) throw fail(400, "Invalid employee ID.");
  const doc = { _id: new mongoose.Types.ObjectId(), ...metadataOf(file, DOCUMENT_TYPE_FOR[kind]) };
  const out = await Employee.updateOne({ _id: id }, { $push: { documents: doc } });
  if (!out.matchedCount) throw fail(404, "Employee not found.");
  return { document: { _id: doc._id, documentType: doc.documentType, originalName: doc.originalName, uploadedAt: new Date() } };
};
