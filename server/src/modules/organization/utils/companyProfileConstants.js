// Company Profile constants (spec §4). The client keeps a mirror in
// client/src/modules/organization/config/companyOptions.js — keep codes in sync.

import { resolveEntityProof } from "./companyValidators.js";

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
  "signatory_photo",
  "signatory_aadhaar",
  "section8_licence",
  "firm_registration_certificate",
  "trust_deed",
  "registration_12a",
  "registration_80g",
  "society_registration_certificate",
  "bye_laws",
  "fc1_certificate",
  "other",
  "logo",
];

// --------------------------------------------------
// 01 Basic info: registration proof by entity type
// --------------------------------------------------
// SAME DATA as ENTITY_PROOF in client companyOptions.js;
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
// Company-added portal names are stored as "custom_<slug>" keys
// (Company.dscPortalOptions).
export const MAX_CUSTOM_DSC_PORTALS = 30;

// DSC custody (CompanyDsc.custody.status):
//   in_box          in the company's DSC box, at slotNo
//   issue_pending   HR issued it to an employee, who hasn't accepted yet
//   with_employee   the employee accepted it
//   return_pending  the employee returned it; HR hasn't accepted yet
export const DSC_CUSTODY_STATUSES = ["in_box", "issue_pending", "with_employee", "return_pending"];
export const DSC_CUSTODY_ACTIONS = ["issued", "issue_accepted", "issue_declined", "issue_cancelled", "return_requested", "return_accepted"];
// Secrets kept per DSC (encrypted with DSC_SECRET_KEY, never listed).
export const DSC_SECRET_FIELDS = ["tokenPassword", "ekycPin", "downloadKey"];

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
  "dsc",
  "document",
];
export const AUDIT_ACTIONS = [
  "create",
  "update",
  "delete",
  "view",
  "submit",
  "approve",
  "reject",
  "verify",
  "withdraw",
  // DSC secrets and custody (companyDscService).
  "reveal",
  "clear",
  "issue",
  "accept",
  "decline",
  "cancel",
  "return",
];
