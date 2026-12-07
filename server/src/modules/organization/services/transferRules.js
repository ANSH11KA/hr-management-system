// Employee transfers: the rules, with no database access. Used by
// employeeTransferService.js.

import { randomBytes } from "crypto";

export const TRANSFER_STATUSES = ["Draft", "Pending", "Approved", "Rejected", "Cancelled", "Applied"];

// Statuses that block another transfer for the same employee (also a
// unique partial index on EmployeeTransfer).
export const OPEN_TRANSFER_STATUSES = ["Draft", "Pending", "Approved"];

// Types a transfer request may have (draft → approval → apply).
export const TRANSFER_TYPES = [
  "Business Unit Transfer",
  "Department Transfer",
  "Designation Change",
  "Location Transfer",
  "Manager Change",
  "Promotion",
  "Multiple Changes",
];

// A correction of a mistake in the record: HR only, applied at once,
// kept in the history as a correction rather than a transfer. Stored as
// an EmployeeTransfer of this type.
export const CORRECTION_TYPE = "Correction";
export const RECORD_TYPES = [...TRANSFER_TYPES, CORRECTION_TYPE];

// Employee fields represented by a transfer assignment.
export const ASSIGNMENT_FIELDS = [
  "company",
  "businessUnit",
  "department",
  "subDepartment",
  "designation",
  "jobLevel",
  "location",
  "reportingManager",
  "functionalManager",
  "projectManagers",
  "siteManager",
];

// Statuses an employee may be transferred in.
export const TRANSFERABLE_STATUSES = ["active", "probation"];

export const createError = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode });

// A calendar date in the Indian timezone (YYYY-MM-DD).
export const getIndiaDateKey = (date) => {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day}`;
};

// The effective date: "YYYY-MM-DD" (a date picker, kept as that day) or
// anything Date understands (its IST day). Throws 400 when missing or
// invalid.
export const parseTransferEffectiveDate = (value) => {
  const invalid = () => createError("A valid transfer effective date is required.");
  if (!value) throw invalid();

  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [year, month, day] = value.split("-").map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));
    if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) throw invalid();
    return { date, dateKey: value };
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) throw invalid();
  return { date, dateKey: getIndiaDateKey(date) };
};

// Optional references as a string or null.
export const normalizeId = (value) => (value ? String(value._id || value) : null);
export const sameId = (first, second) => normalizeId(first) === normalizeId(second);

// A unique-looking reference: TRF-YYYYMMDD-XXXXXXXX (IST date).
export const generateTransferNumber = (now = new Date()) =>
  `TRF-${getIndiaDateKey(now).replace(/-/g, "")}-${randomBytes(4).toString("hex").toUpperCase()}`;

// An Employee's current assignment as a transfer snapshot.
export const buildAssignmentSnapshot = (employee) => ({
  company: employee.company || null,
  businessUnit: employee.businessUnitId || null,
  department: employee.departmentId || null,
  subDepartment: employee.subDepartmentId || null,
  designation: employee.designationId || null,
  jobLevel: employee.jobLevelId || null,
  location: employee.locationId || null,
  reportingManager: employee.manager || null,
  functionalManager: employee.functionalManager || null,
  projectManagers: employee.projectManagers || [],
  siteManager: employee.siteManager || null,
});

const sortedIds = (list) => (list || []).map(normalizeId).filter(Boolean).sort();

// Whether the employee's current assignment still matches a transfer's
// "from" snapshot (project managers in any order).
export const assignmentsMatch = (current, snapshot) => ASSIGNMENT_FIELDS.every((field) => assignmentsMatchOn(field, current, snapshot));

// The assignment fields that differ between two snapshots.
export const changedFields = (from, to) => ASSIGNMENT_FIELDS.filter((field) => !assignmentsMatchOn(field, from, to));

const assignmentsMatchOn = (field, a, b) => {
  if (field === "projectManagers") {
    const x = sortedIds(a[field]);
    const y = sortedIds(b[field]);
    return x.length === y.length && x.every((value, index) => value === y[index]);
  }
  return sameId(a[field], b[field]);
};

// A transfer or correction must change something; a promotion must change
// the designation or the job level. Throws 400.
export const assertChangeFitsType = ({ transferType, from, to }) => {
  const changed = changedFields(from, to);
  if (!changed.length) throw createError("Nothing changes: pick at least one new value.");
  if (transferType === "Promotion" && !changed.includes("designation") && !changed.includes("jobLevel")) {
    throw createError("A promotion must change the designation or the job level.");
  }
  return changed;
};

// A correction needs a reason of 10 to 2000 characters. Returns it trimmed.
export const validateCorrectionReason = (reason) => {
  const text = typeof reason === "string" ? reason.trim() : "";
  if (text.length < 10) throw createError("Say what was wrong, in at least 10 characters.");
  if (text.length > 2000) throw createError("The reason cannot exceed 2000 characters.");
  return text;
};

// A transfer destination as organization validation input.
export const buildOrganizationInput = (assignment) => ({
  company: assignment.company,
  businessUnitId: assignment.businessUnit,
  departmentId: assignment.department,
  subDepartmentId: assignment.subDepartment,
  designationId: assignment.designation,
  jobLevelId: assignment.jobLevel,
  locationId: assignment.location,
  manager: assignment.reportingManager,
  functionalManager: assignment.functionalManager,
  projectManagers: assignment.projectManagers || [],
  siteManager: assignment.siteManager,
});

// Checks a new transfer's text fields and type. Returns the trimmed
// values; throws 400. `today` is the IST date key.
export const validateTransferRequest = ({ effectiveDate, reason, backdatedReason = "", transferType = "Multiple Changes", notes = "", today }) => {
  const parsed = parseTransferEffectiveDate(effectiveDate);
  const isBackdated = parsed.dateKey < today;
  const backdated = typeof backdatedReason === "string" ? backdatedReason.trim() : "";

  if (isBackdated && backdated.length < 5) {
    throw createError("A backdated transfer requires an explanation of at least 5 characters.");
  }
  if (backdated.length > 2000) throw createError("Backdated reason cannot exceed 2000 characters.");
  if (typeof reason !== "string" || reason.trim().length < 5) {
    throw createError("Transfer reason must contain at least 5 characters.");
  }
  if (!TRANSFER_TYPES.includes(transferType)) throw createError("Invalid transfer type.");

  return {
    effectiveDate: parsed.date,
    effectiveDateKey: parsed.dateKey,
    isBackdated,
    reason: reason.trim(),
    backdatedReason: backdated,
    transferType,
    notes: typeof notes === "string" ? notes.trim() : "",
  };
};

// A rejection needs a reason of at least 5 characters. Throws 400.
export const validateReviewDecision = (decision, rejectionReason = "") => {
  if (!["Approved", "Rejected"].includes(decision)) throw createError("Review decision must be Approved or Rejected.");
  if (decision === "Rejected" && (typeof rejectionReason !== "string" || rejectionReason.trim().length < 5)) {
    throw createError("A rejection reason of at least 5 characters is required.");
  }
  return decision === "Rejected" ? rejectionReason.trim() : "";
};

// Why an approved transfer can't be applied yet, as an error, or null
// (dates as IST keys). Checked in this order.
export const applyBlocker = ({ status, effectiveDateKey, today, employeeStatus, assignmentUnchanged }) => {
  if (status !== "Approved") return createError("Only approved transfer requests can be applied.", 409);
  if (effectiveDateKey > today) return createError("This transfer cannot be applied before its effective date.");
  if (!TRANSFERABLE_STATUSES.includes(employeeStatus)) return createError("Only active or probation employees can receive a transfer.");
  if (!assignmentUnchanged) {
    return createError(
      "The employee's current organization assignment has changed since this transfer was created. Please create a new transfer request.",
      409
    );
  }
  return null;
};
