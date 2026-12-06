// Mirror of server/src/modules/organization/utils/companyProfileConstants.js.
// Keep the codes in sync; labels live here.

import { REGISTRATION_FORMATS, registrationNumberLabel, resolveEntityProof } from "../utils/companyValidators.js";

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

// --------------------------------------------------
// 01 Basic info: registration proof by entity type
// --------------------------------------------------
// SAME DATA as ENTITY_PROOF in server companyProfileConstants.js;
// server/test/companyEntityProof.test.js fails if they differ.
//
//   proof:      { category, title, hint, required }   the Step 1 upload
//   number:     { label, format, required }           format: PROOF_NUMBER_FORMATS key
//   supporting: [{ category, title }]                  optional checklist (08 Documents)
//   options:    [{ value, label, proof, number }]      pick one (proprietorship)
// "Complete" in the section status needs only the required proof and,
// where number.required, the number.

const COMPANY_PROOF = {
  category: "certificate_of_incorporation",
  title: "Certificate of Incorporation",
  hint: "Issued by the Registrar of Companies (MCA). Details are read from it and offered below.",
  required: true,
};
const CIN_NUMBER = { label: "CIN", format: "cin", required: true };
const MOA_AOA = [
  { category: "moa", title: "Memorandum of Association (MOA)" },
  { category: "aoa", title: "Articles of Association (AOA)" },
];

export const ENTITY_PROOF = {
  private_limited: { proof: COMPANY_PROOF, number: CIN_NUMBER, supporting: MOA_AOA },
  public_limited: { proof: COMPANY_PROOF, number: CIN_NUMBER, supporting: MOA_AOA },
  opc: { proof: COMPANY_PROOF, number: CIN_NUMBER, supporting: MOA_AOA },
  section8: {
    proof: COMPANY_PROOF,
    number: CIN_NUMBER,
    supporting: [...MOA_AOA, { category: "section8_licence", title: "Section 8 licence" }],
  },
  producer: { proof: COMPANY_PROOF, number: CIN_NUMBER, supporting: MOA_AOA },
  llp: {
    proof: {
      category: "certificate_of_incorporation",
      title: "Certificate of Incorporation",
      hint: "The LLP's certificate from the Registrar (MCA). Details are read from it and offered below.",
      required: true,
    },
    number: { label: "LLPIN", format: "llpin", required: true },
    supporting: [{ category: "llp_agreement", title: "LLP Agreement" }],
  },
  partnership: {
    proof: {
      category: "partnership_deed",
      title: "Partnership Deed",
      hint: "The signed partnership deed. Details are read from it and offered below.",
      required: true,
    },
    number: { label: "Firm registration no.", format: "registration", required: false },
    supporting: [
      { category: "firm_registration_certificate", title: "Certificate of Registration (Registrar of Firms)" },
    ],
  },
  proprietorship: {
    supporting: [],
    options: [
      {
        value: "udyam",
        label: "Udyam certificate",
        proof: {
          category: "udyam_certificate",
          title: "Udyam certificate",
          hint: "The Udyam Registration Certificate (MSME).",
          required: true,
        },
        number: { label: "Udyam no.", format: "udyam", required: true },
      },
      {
        value: "gst",
        label: "GST certificate",
        proof: {
          category: "gst_certificate",
          title: "GST certificate",
          hint: "The GST registration certificate (Form GST REG-06).",
          required: true,
        },
        number: { label: "GSTIN", format: "gstin", required: true },
      },
      {
        value: "shops_establishment",
        label: "Shops & Establishment licence",
        proof: {
          category: "shops_establishment",
          title: "Shops & Establishment licence",
          hint: "The registration certificate or licence under the state Shops & Establishments Act.",
          required: true,
        },
        number: { label: "Licence no.", format: "registration", required: true },
      },
    ],
  },
  trust: {
    proof: {
      category: "trust_deed",
      title: "Trust Deed (registered)",
      hint: "The trust deed as registered with the Sub-Registrar.",
      required: true,
    },
    number: { label: "Trust registration no.", format: "registration", required: true },
    supporting: [
      { category: "registration_12a", title: "12A registration" },
      { category: "registration_80g", title: "80G registration" },
    ],
  },
  society: {
    proof: {
      category: "society_registration_certificate",
      title: "Certificate of Registration",
      hint: "Issued by the Registrar of Societies.",
      required: true,
    },
    number: { label: "Registration no.", format: "registration", required: true },
    supporting: [{ category: "bye_laws", title: "Bye-laws / rules" }],
  },
  cooperative: {
    proof: {
      category: "society_registration_certificate",
      title: "Certificate of Registration",
      hint: "Issued by the Registrar of Co-operative Societies.",
      required: true,
    },
    number: { label: "Registration no.", format: "registration", required: true },
    supporting: [{ category: "bye_laws", title: "Bye-laws / rules" }],
  },
  foreign: {
    proof: {
      category: "fc1_certificate",
      title: "Certificate of Registration (FC-1)",
      hint: "The certificate the Registrar of Companies issues on the Form FC-1 filing.",
      required: true,
    },
    number: { label: "FCRN", format: "fcrn", required: true },
    supporting: [],
  },
  other: {
    proof: {
      category: "other",
      title: "Registration document",
      hint: "The document that registers this entity.",
      required: true,
    },
    number: { label: "Registration no.", format: "registration", required: false },
    supporting: [],
  },
};

export const entityProof = (entityType, option) => resolveEntityProof(ENTITY_PROOF, entityType, option);

// Whether a stored proof's document category fits a resolved rule. "other"
// always fits: proofs uploaded before these rules were filed that way.
export const proofCategoryMatches = (category, rule) =>
  !rule?.proof || category === rule.proof.category || category === "other";

// The registration-number label follows the entity type and, for
// proprietorships, the proof picked.
export const registrationLabel = (entityType, option) =>
  entityProof(entityType, option)?.number?.label || registrationNumberLabel(entityType);

const NUMBER_EXAMPLES = {
  cin: "21 characters, e.g. U72900MH2019PTC123456",
  llpin: "e.g. AAB-1234",
  udyam: "e.g. UDYAM-MH-12-1234567",
  gstin: "15 characters, e.g. 27AAPCA1234F1ZV",
  fcrn: `${REGISTRATION_FORMATS.fcrn.hint.replace(/\.$/, "")}, e.g. ${REGISTRATION_FORMATS.fcrn.placeholder}`,
  registration: REGISTRATION_FORMATS.general.hint,
};

// Example shown under the registration number field ("" for free text).
export const registrationExample = (entityType, option) =>
  NUMBER_EXAMPLES[entityProof(entityType, option)?.number?.format] || "";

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
export const proofCategoryFor = (entityType, option) => entityProof(entityType, option)?.proof?.category || "other";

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
  { value: "signatory_photo", label: "Signatory photograph" },
  { value: "signatory_aadhaar", label: "Signatory Aadhaar card" },
  { value: "section8_licence", label: "Section 8 licence" },
  { value: "firm_registration_certificate", label: "Firm registration certificate" },
  { value: "trust_deed", label: "Trust Deed" },
  { value: "registration_12a", label: "12A registration" },
  { value: "registration_80g", label: "80G registration" },
  { value: "society_registration_certificate", label: "Certificate of Registration (society / cooperative)" },
  { value: "bye_laws", label: "Bye-laws / rules" },
  { value: "fc1_certificate", label: "Certificate of Registration (FC-1)" },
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
