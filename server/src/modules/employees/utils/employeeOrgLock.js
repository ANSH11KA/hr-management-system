// Fields the employee PUT no longer changes. They change only through a
// transfer or promotion (organization/transfers), a lifecycle action, or
// HR's "Correct a mistake" (POST /employees/:id/corrections), so every
// change is in the employee's history. Pure.
//
// Forms send the whole record back, so a locked field sent with its
// current value is fine; only a different value is refused.

export const LOCKED_FIELDS = {
  company: "Company",
  businessUnitId: "Business unit",
  locationId: "Location",
  department: "Department",
  departmentId: "Department",
  subDepartmentId: "Sub-department",
  designation: "Designation",
  designationId: "Designation",
  jobLevelId: "Job level",
  manager: "Reporting manager",
  functionalManager: "Functional manager",
  projectManagers: "Project managers",
  siteManager: "Site manager",
  // Changes through a lifecycle action (confirm, notice, exit, rejoin).
  employmentStatus: "Employment status",
};

const TEXT_FIELDS = new Set(["department", "designation", "employmentStatus"]);

const idOf = (value) => (value ? String(value._id || value) : "");

// Multipart bodies send the list as JSON text.
const idList = (value) => {
  let list = value;
  if (typeof value === "string") {
    try {
      list = value.trim() ? JSON.parse(value) : [];
    } catch {
      return null;
    }
  }
  if (!Array.isArray(list)) return null;
  return list.map(idOf).filter(Boolean).sort();
};

const unchanged = (key, sent, current) => {
  if (TEXT_FIELDS.has(key)) return String(sent ?? "").trim() === String(current ?? "").trim();
  if (key === "projectManagers") {
    const a = idList(sent);
    const b = idList(current || []);
    return a !== null && a.length === b.length && a.every((id, index) => id === b[index]);
  }
  return idOf(sent) === idOf(current);
};

// Labels of the locked fields `body` would change (each label once).
export const lockedFieldChanges = (body = {}, employee = {}) => [
  ...new Set(
    Object.keys(LOCKED_FIELDS)
      .filter((key) => body[key] !== undefined && !unchanged(key, body[key], employee[key]))
      .map((key) => LOCKED_FIELDS[key])
  ),
];

export const lockedFieldsMessage = (labels) => {
  const organization = labels.filter((label) => label !== LOCKED_FIELDS.employmentStatus);
  const parts = [];
  if (organization.length) {
    parts.push(`${organization.join(", ")} can't be changed here. Use a transfer or promotion, or "Correct a mistake" if the record is wrong.`);
  }
  if (organization.length < labels.length) {
    parts.push("Employment status changes through the employment lifecycle (confirm, notice, exit, rejoin).");
  }
  return parts.join(" ");
};
