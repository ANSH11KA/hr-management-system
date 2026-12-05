// Company Profile constants (spec §4). The client keeps a mirror in
// client/src/modules/organization/config/companyOptions.js — keep codes in sync.

export const ENTITY_TYPES = [
  "private_limited",
  "public_limited",
  "opc",
  "llp",
  "partnership",
  "proprietorship",
  "section8",
  "producer",
  "foreign",
  "trust",
  "society",
  "cooperative",
  "other",
];

export const COMPANY_STATUSES = [
  "active",
  "inactive",
  "under_closure",
  "struck_off",
];

// Statuses in which the company is still operational for HR purposes
// (other org modules filter on Company.isActive).
export const OPERATIONAL_STATUSES = ["active", "under_closure"];

// 02 Legal & addresses.
export const ADDRESS_TYPES = ["registered", "corporate", "head_office", "branch", "other"];

// 03 Tax & registrations.
export const REGISTRATION_TYPES = [
  "gstin",
  "pf_establishment",
  "pf_subcode",
  "esic_employer",
  "esic_subcode",
  "pt_ptrc",
  "pt_ptec",
  "shops_establishment",
  "lwf",
  "factory_licence",
  "clra_licence",
  "other",
];

// Used by both TANs and statutory registrations.
export const REGISTRATION_STATUSES = [
  "applied",
  "active",
  "suspended",
  "cancelled",
  "not_applicable",
];

export const GST_TYPES = [
  "regular",
  "composition",
  "sez_unit",
  "sez_developer",
  "casual",
  "isd",
  "non_resident",
  "tds_tcs",
];

// 08 Documents. "logo" is internal (Basic info logo), not shown as a type.
export const DOCUMENT_CATEGORIES = [
  "certificate_of_incorporation",
  "pan_card",
  "tan_certificate",
  "gst_certificate",
  "moa",
  "aoa",
  "llp_agreement",
  "partnership_deed",
  "udyam_certificate",
  "pf_certificate",
  "esic_certificate",
  "pt_certificate",
  "shops_establishment",
  "cancelled_cheque",
  "board_resolution",
  "dsc",
  "other",
  "logo",
];

// Stored review status. "Expired" / "Expiring" are derived from expiresOn.
export const DOCUMENT_STATUSES = ["pending", "verified", "rejected"];

// Days before expiry that count as "expiring" (spec §1 needs-attention rule).
export const EXPIRY_WARNING_DAYS = 30;

// Expiry reminder thresholds in days (spec §7).
export const EXPIRY_REMINDER_DAYS = [30, 15, 7];

// 04 Bank accounts.
export const ACCOUNT_TYPES = ["current", "savings", "cash_credit", "overdraft", "other"];
export const ACCOUNT_PURPOSES = ["salary", "operations", "tax", "vendor", "other"];
// Penny-drop / manual verification of the account.
export const BANK_VERIFICATION_STATUSES = ["pending", "verified", "rejected"];
// Maker-checker state of the account record.
// "withdrawn": a never-approved account whose request the requester withdrew.
export const APPROVAL_STATUSES = ["pending_approval", "approved", "rejected", "withdrawn"];

// 05 Portal credentials. No password field exists anywhere.
export const PORTAL_TYPES = [
  "gst",
  "epfo",
  "esic",
  "income_tax",
  "mca",
  "pt",
  "udyam",
  "shram_suvidha",
  "other",
];
export const PORTAL_STATUSES = ["active", "pending_verification", "needs_update", "inactive"];

// 06 Signatories & DSC.
export const SIGNATORY_DESIGNATIONS = [
  "director",
  "managing_director",
  "company_secretary",
  "partner",
  "proprietor",
  "authorized_representative",
  "other",
];
export const DSC_TYPES = ["class3_signing", "class3_encryption", "class3_combo"];
export const DSC_PORTALS = ["mca", "income_tax", "gst", "epfo"];

// 09 Settings.
export const DATE_FORMATS = ["DD/MM/YYYY", "MM/DD/YYYY", "YYYY-MM-DD"];
export const LANGUAGES = ["en", "hi"];

// Audit log entity names.
export const AUDIT_ENTITIES = [
  "company",
  "address",
  "tan",
  "registration",
  "bank_account",
  "portal",
  "portal_section",
  "signatory",
  "document",
];
export const AUDIT_ACTIONS = ["create", "update", "delete", "view", "submit", "approve", "reject", "verify", "withdraw"];
