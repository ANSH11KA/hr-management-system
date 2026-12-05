// Mirror of server/src/modules/organization/utils/companyProfileConstants.js.
// Keep the codes in sync; labels live here.

import { CIN_ENTITY_TYPES, registrationNumberLabel } from "../utils/companyValidators.js";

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

// Spec §4/01: the registration-number label follows the entity type.
// Defined once in the shared validators.
export const registrationLabel = registrationNumberLabel;

// Example shown under the registration number field.
export const registrationExample = (entityType) => {
  if (CIN_ENTITY_TYPES.includes(entityType)) return "21 characters, e.g. U72900MH2019PTC123456";
  if (entityType === "llp") return "e.g. AAB-1234";
  return "";
};

// 02 Legal & addresses
export const ADDRESS_TYPES = [
  { value: "registered", label: "Registered office" },
  { value: "corporate", label: "Corporate office" },
  { value: "head_office", label: "Head office" },
  { value: "branch", label: "Branch" },
  { value: "other", label: "Other" },
];

// 03 Tax & registrations
export const REGISTRATION_TYPES = [
  { value: "gstin", label: "GSTIN", group: "gst", documentCategory: "gst_certificate" },
  { value: "pf_establishment", label: "PF establishment", group: "pf", documentCategory: "pf_certificate" },
  { value: "pf_subcode", label: "PF sub-code", group: "pf", documentCategory: "pf_certificate" },
  { value: "esic_employer", label: "ESIC employer code", group: "esic", documentCategory: "esic_certificate" },
  { value: "esic_subcode", label: "ESIC sub-code", group: "esic", documentCategory: "esic_certificate" },
  { value: "pt_ptrc", label: "PT – PTRC", group: "pt", documentCategory: "pt_certificate" },
  { value: "pt_ptec", label: "PT – PTEC", group: "pt", documentCategory: "pt_certificate" },
  { value: "shops_establishment", label: "Shops & Establishment", group: "se", documentCategory: "shops_establishment" },
  { value: "lwf", label: "Labour Welfare Fund", group: "lwf", documentCategory: "other" },
  { value: "factory_licence", label: "Factory licence", group: "other", documentCategory: "other" },
  { value: "clra_licence", label: "CLRA licence", group: "other", documentCategory: "other" },
  { value: "other", label: "Other", group: "other", documentCategory: "other" },
];

export const REGISTRATION_FILTERS = [
  { value: "all", label: "All" },
  { value: "gst", label: "GST" },
  { value: "pf", label: "PF" },
  { value: "esic", label: "ESIC" },
  { value: "pt", label: "PT" },
  { value: "se", label: "S&E" },
  { value: "lwf", label: "LWF" },
];

export const REGISTRATION_STATUSES = [
  { value: "applied", label: "Applied" },
  { value: "active", label: "Active" },
  { value: "suspended", label: "Suspended" },
  { value: "cancelled", label: "Cancelled" },
  { value: "not_applicable", label: "Not applicable" },
];

export const GST_TYPES = [
  { value: "regular", label: "Regular" },
  { value: "composition", label: "Composition" },
  { value: "sez_unit", label: "SEZ Unit" },
  { value: "sez_developer", label: "SEZ Developer" },
  { value: "casual", label: "Casual Taxable Person" },
  { value: "isd", label: "Input Service Distributor" },
  { value: "non_resident", label: "Non-Resident Taxable Person" },
  { value: "tds_tcs", label: "TDS/TCS" },
];

// Document category for the registration proof uploaded in Basic info.
export const proofCategoryFor = (entityType) => {
  if (CIN_ENTITY_TYPES.includes(entityType) || entityType === "llp") return "certificate_of_incorporation";
  if (entityType === "partnership") return "partnership_deed";
  return "other";
};

// --- 04 Bank accounts ---------------------------------------------------
export const ACCOUNT_TYPES = [
  { value: "current", label: "Current" },
  { value: "savings", label: "Savings" },
  { value: "cash_credit", label: "Cash credit" },
  { value: "overdraft", label: "Overdraft" },
  { value: "other", label: "Other" },
];

export const ACCOUNT_PURPOSES = [
  { value: "salary", label: "Salary disbursement" },
  { value: "operations", label: "Business operations" },
  { value: "tax", label: "Tax payments" },
  { value: "vendor", label: "Vendor payments" },
  { value: "other", label: "Other" },
];

export const BANK_VERIFICATION = {
  pending: { label: "Pending verification", tone: "warn" },
  verified: { label: "Verified", tone: "ok" },
  rejected: { label: "Verification failed", tone: "danger" },
};

export const BANK_APPROVAL = {
  pending_approval: { label: "Pending approval", tone: "warn" },
  approved: { label: "Approved", tone: "ok" },
  rejected: { label: "Rejected", tone: "danger" },
  withdrawn: { label: "Withdrawn", tone: "neutral" },
};

// --- 05 Portal credentials ----------------------------------------------
export const PORTALS = [
  { value: "gst", label: "GST", url: "https://services.gst.gov.in" },
  { value: "epfo", label: "EPFO", url: "https://unifiedportal-emp.epfindia.gov.in" },
  { value: "esic", label: "ESIC", url: "https://www.esic.gov.in" },
  { value: "income_tax", label: "Income Tax", url: "https://www.incometax.gov.in" },
  { value: "mca", label: "MCA V3", url: "https://www.mca.gov.in" },
  { value: "pt", label: "Professional Tax (state)", url: "" },
  { value: "udyam", label: "Udyam", url: "https://udyamregistration.gov.in" },
  { value: "shram_suvidha", label: "Shram Suvidha", url: "https://shramsuvidha.gov.in" },
  { value: "other", label: "Other", url: "" },
];

export const PORTAL_STATUSES = [
  { value: "active", label: "Active" },
  { value: "pending_verification", label: "Pending verification" },
  { value: "needs_update", label: "Needs update" },
  { value: "inactive", label: "Inactive" },
];

// --- 06 Signatories & DSC -------------------------------------------------
export const SIGNATORY_DESIGNATIONS = [
  { value: "director", label: "Director" },
  { value: "managing_director", label: "Managing Director" },
  { value: "company_secretary", label: "Company Secretary" },
  { value: "partner", label: "Partner" },
  { value: "proprietor", label: "Proprietor" },
  { value: "authorized_representative", label: "Authorized Representative" },
  { value: "other", label: "Other" },
];

export const DSC_TYPES = [
  { value: "class3_signing", label: "Class 3 – Signing" },
  { value: "class3_encryption", label: "Class 3 – Encryption" },
  { value: "class3_combo", label: "Class 3 – Combo" },
];

export const DSC_PORTALS = [
  { value: "mca", label: "MCA" },
  { value: "income_tax", label: "Income Tax" },
  { value: "gst", label: "GST" },
  { value: "epfo", label: "EPFO" },
];

// --- 08 Documents --------------------------------------------------------
export const DOCUMENT_CATEGORIES = [
  { value: "certificate_of_incorporation", label: "Certificate of Incorporation" },
  { value: "pan_card", label: "PAN card" },
  { value: "tan_certificate", label: "TAN certificate" },
  { value: "gst_certificate", label: "GST certificate" },
  { value: "moa", label: "MOA" },
  { value: "aoa", label: "AOA" },
  { value: "llp_agreement", label: "LLP Agreement" },
  { value: "partnership_deed", label: "Partnership Deed" },
  { value: "udyam_certificate", label: "Udyam certificate" },
  { value: "pf_certificate", label: "PF certificate" },
  { value: "esic_certificate", label: "ESIC certificate" },
  { value: "pt_certificate", label: "PT certificate" },
  { value: "shops_establishment", label: "Shops & Establishment" },
  { value: "cancelled_cheque", label: "Cancelled cheque" },
  { value: "board_resolution", label: "Board resolution" },
  { value: "dsc", label: "DSC" },
  { value: "other", label: "Other" },
];

export const DOCUMENT_STATUSES = [
  { value: "all", label: "All" },
  { value: "pending", label: "Pending" },
  { value: "verified", label: "Verified" },
  { value: "rejected", label: "Rejected" },
  { value: "expiring", label: "Expiring" },
  { value: "expired", label: "Expired" },
  { value: "not_linked", label: "Not linked" },
];

// --- 09 Settings ---------------------------------------------------------
export const COUNTRIES = ["India", "United States", "United Kingdom", "Singapore", "United Arab Emirates", "Australia", "Canada", "Germany"];
export const CURRENCIES = ["INR", "USD", "GBP", "EUR", "SGD", "AED", "AUD", "CAD"];
export const TIME_ZONES = [
  "Asia/Kolkata",
  "Asia/Dubai",
  "Asia/Singapore",
  "Europe/London",
  "Europe/Berlin",
  "America/New_York",
  "America/Chicago",
  "America/Los_Angeles",
  "Australia/Sydney",
  "UTC",
];
export const DATE_FORMATS = ["DD/MM/YYYY", "MM/DD/YYYY", "YYYY-MM-DD"];
export const LANGUAGES = [
  { value: "en", label: "English" },
  { value: "hi", label: "Hindi" },
];
export const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
].map((label, index) => ({ value: index + 1, label }));
