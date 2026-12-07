// Company policy rules. Pure (no database).
//
// Life cycle: Draft -> Published -> Archived.
//   - A draft is edited freely, then published as version 1.
//   - A published policy's text, document and effective date change only
//     by publishing a new version (with a note); employees acknowledge each
//     version. Title, description, category and audience can be edited in
//     place (recorded in the history).
//   - Archiving ends it; an archived policy is read-only.
// Older records: "Inactive" means Archived; a published policy with no
// stored version counts as version 1; legacy categories stay readable.

const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });

export const POLICY_CATEGORIES = Object.freeze([
  "Attendance",
  "Leave",
  "WFH",
  "Code of Conduct",
  "Handbook",
  "Holiday",
  "Probation",
  "Payroll",
  "Exit",
  "Other",
]);
export const LEGACY_POLICY_CATEGORIES = Object.freeze(["HR Policies", "IT & Security"]);

export const POLICY_STATUSES = Object.freeze(["Draft", "Published", "Archived"]);
export const LEGACY_POLICY_STATUSES = Object.freeze(["Inactive"]);

export const displayStatus = (status) => (status === "Inactive" ? "Archived" : status);

export const currentVersionOf = (policy) => {
  if (policy?.version) return policy.version;
  return ["Published", "Archived", "Inactive"].includes(policy?.status) && policy?.publishedAt ? 1 : 0;
};

// Fields a published policy can change without a new version.
export const IN_PLACE_FIELDS = Object.freeze(["title", "description", "category", "audience"]);
export const VERSIONED_FIELDS = Object.freeze(["content", "effectiveDate", "attachment"]);

// What an update may change, given the status. Throws 409 otherwise.
export const assertEditable = (policy, changedFields = [], { hasFile = false } = {}) => {
  const status = displayStatus(policy.status);
  if (status === "Archived") throw fail(409, "An archived policy can't be changed.");
  if (status === "Published") {
    const versioned = changedFields.filter((field) => VERSIONED_FIELDS.includes(field));
    if (versioned.length || hasFile) {
      throw fail(409, "The text, document and effective date of a published policy change by publishing a new version.");
    }
  }
};

// Status changes: action -> allowed from.
const TRANSITIONS = {
  publish: { from: ["Draft"], to: "Published" },
  new_version: { from: ["Published"], to: "Published" },
  archive: { from: ["Draft", "Published"], to: "Archived" },
};

export const assertTransition = (policy, action) => {
  const rule = TRANSITIONS[action];
  if (!rule) throw fail(400, "Unknown policy action.");
  const status = displayStatus(policy.status);
  if (!rule.from.includes(status)) {
    const why = { publish: "Only a draft can be published.", new_version: "Only a published policy gets new versions.", archive: "This policy is already archived." };
    throw fail(409, why[action]);
  }
  return rule.to;
};

// A category for new or edited policies; legacy ones only if unchanged.
export const assertCategory = (category, { current } = {}) => {
  if (category === undefined) return undefined;
  if (POLICY_CATEGORIES.includes(category)) return category;
  if (LEGACY_POLICY_CATEGORIES.includes(category) && category === current) return category;
  throw fail(400, `Category must be one of: ${POLICY_CATEGORIES.join(", ")}.`);
};

const idsOf = (list) => (list || []).map((value) => String(value?._id ?? value));
const lower = (value) => String(value || "").trim().toLowerCase();

// Whether a policy (or announcement) audience includes an employee.
//   audience: { companies, departments, locations }; empty lists = everyone
//   employee: { company, department, locationId } (null: no employee record)
export const audienceIncludes = (audience = {}, employee = null) => {
  const companies = idsOf(audience.companies);
  const departments = (audience.departments || []).map(lower).filter(Boolean);
  const locations = idsOf(audience.locations);
  if (!companies.length && !departments.length && !locations.length) return true;
  if (!employee) return false;
  if (companies.length && !companies.includes(String(employee.company?._id ?? employee.company ?? ""))) return false;
  if (departments.length && !departments.includes(lower(employee.department))) return false;
  if (locations.length && !locations.includes(String(employee.locationId?._id ?? employee.locationId ?? ""))) return false;
  return true;
};

// Whether the current version is in effect (published, effective date
// reached). today: a Date.
export const inEffect = (policy, today = new Date()) =>
  displayStatus(policy.status) === "Published" && (!policy.effectiveDate || new Date(policy.effectiveDate) <= today);

// The snapshot of the current text as a version.
export const versionSnapshot = (policy, { version, by, at = new Date(), changeNote = "" }) => ({
  version,
  title: policy.title,
  content: policy.content || "",
  attachment: policy.attachment?.filePath ? { ...policy.attachment } : undefined,
  effectiveDate: policy.effectiveDate || null,
  publishedAt: at,
  publishedBy: by || null,
  changeNote,
});

// The policy as a client sees it: Inactive shown as Archived, the current
// version number filled in. Employees don't get the history.
export const policyView = (policy, { manager = false } = {}) => {
  const plain = typeof policy?.toObject === "function" ? policy.toObject() : { ...policy };
  plain.status = displayStatus(plain.status);
  plain.version = currentVersionOf(policy);
  if (!manager) {
    delete plain.history;
    delete plain.createdBy;
    delete plain.updatedBy;
  }
  return plain;
};
