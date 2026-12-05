// Mirror of server/src/modules/organization/utils/companyProfileConstants.js.
// Keep the codes in sync; labels live here.

export const ENTITY_TYPES = [
  { value: "private_limited", label: "Private Limited Company" },
  { value: "public_limited", label: "Public Limited Company" },
  { value: "opc", label: "One Person Company (OPC)" },
  { value: "llp", label: "Limited Liability Partnership (LLP)" },
  { value: "partnership", label: "Partnership Firm" },
  { value: "proprietorship", label: "Sole Proprietorship" },
  { value: "section8", label: "Section 8 Company" },
  { value: "producer", label: "Producer Company" },
  { value: "foreign", label: "Foreign Company / Branch Office" },
  { value: "trust", label: "Trust" },
  { value: "society", label: "Society" },
  { value: "cooperative", label: "Cooperative Society" },
  { value: "other", label: "Other" },
];

// Short labels for badges in the header and list.
const ENTITY_SHORT = {
  private_limited: "Pvt Ltd",
  public_limited: "Public Ltd",
  opc: "OPC",
  llp: "LLP",
  partnership: "Partnership",
  proprietorship: "Proprietorship",
  section8: "Section 8",
  producer: "Producer Co.",
  foreign: "Foreign Co.",
  trust: "Trust",
  society: "Society",
  cooperative: "Cooperative",
  other: "Other",
};

export const COMPANY_STATUSES = [
  { value: "active", label: "Active", tone: "ok" },
  { value: "inactive", label: "Inactive", tone: "neutral" },
  { value: "under_closure", label: "Under closure", tone: "warn" },
  { value: "struck_off", label: "Struck off", tone: "danger" },
];

export const companyStatusBadge = (value) => {
  const status = COMPANY_STATUSES.find((item) => item.value === value);
  return status ? { value, label: status.label, tone: status.tone } : { value, label: value || "—", tone: "neutral" };
};

// Company.workingDays stores JavaScript weekday numbers (0 = Sun … 6 = Sat),
// the same format the old Company form used. Values here are those numbers,
// so the Settings chips read and write existing data without conversion.
// Listed Monday first, as in the spec.
export const WEEKDAYS = [
  { value: 1, label: "Mon" },
  { value: 2, label: "Tue" },
  { value: 3, label: "Wed" },
  { value: 4, label: "Thu" },
  { value: 5, label: "Fri" },
  { value: 6, label: "Sat" },
  { value: 0, label: "Sun" },
];

export const labelOf = (list, value) =>
  list.find((item) => item.value === value)?.label || "";

export const entityShortLabel = (value) => ENTITY_SHORT[value] || "";

const CIN_ENTITIES = ["private_limited", "public_limited", "opc", "section8", "producer"];

// Spec §4/01: the registration-number label follows the entity type.
export const registrationLabel = (entityType) => {
  if (CIN_ENTITIES.includes(entityType)) return "CIN";
  if (entityType === "llp") return "LLPIN";
  if (entityType === "partnership") return "Firm Reg. No.";
  if (["trust", "society", "cooperative"].includes(entityType)) return "Reg. No.";
  return "Registration No.";
};
