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
