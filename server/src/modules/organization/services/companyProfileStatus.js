import { OPERATIONAL_STATUSES, entityProof } from "../utils/companyProfileConstants.js";

// Profile completeness and per-section status (spec §1).
//
//   complete         all required fields of the section are filled and valid
//   needs_attention  started, but a required field is missing, or
//                    related.attention[section] lists an issue (invalid
//                    value, expiring/expired registration, and from step 4
//                    pending approvals)
//   not_started      nothing saved for the section
//
// Completeness % = filled required fields / total required fields across
// all sections. Repeatable sections (TAN, registrations, bank accounts,
// portals, signatories, documents) have no fixed required fields, so they
// affect section status but not the percentage. The one exception is the
// registered address, which the spec makes mandatory.
//
// This file is pure (no database access). companyProfileService.js loads
// `related` (counts and issues from the Company* collections).

const filled = (value) => {
  if (value === undefined || value === null) return false;
  if (typeof value === "string") return value.trim() !== "";
  if (Array.isArray(value)) return value.length > 0;
  return true;
};

// 01 Basic info: which proof and number are required depends on the entity
// type (ENTITY_PROOF). Supporting documents never count. Without an entity
// type yet, number and proof both count as required.
const basicRequired = (company) => {
  const rule = entityProof(company.entityType, company.registrationProofOption);
  const required = { name: (c) => c.name, entityType: (c) => c.entityType };

  if (!rule || rule.number?.required) required.registrationNumber = (c) => c.registrationNumber;
  // Entity types with options need an option picked before the proof counts.
  if (!rule || rule.options || rule.proof?.required) {
    required.registrationProof = (c) => (rule?.options && !rule.option ? null : c.registrationProofDocument);
  }
  return required;
};

const SECTION_RULES = {
  basic: {
    required: basicRequired,
    optional: [(c) => c.logo, (c) => c.logoDocument, (c) => c.registrationNumber],
  },
  legal: {
    required: {
      legalName: (c) => c.legalName,
      incorporationDate: (c) => c.incorporationDate,
      // From CompanyAddress. A company whose old embedded address has not
      // been migrated yet (it migrates on first open) still counts it.
      registeredAddress: (c, r) =>
        r.registeredAddress ??
        (filled(c.address?.addressLine1) && filled(c.address?.postalCode)
          ? true
          : null),
    },
    optional: [(c) => c.tradeName, (c, r) => r.addressCount],
  },
  tax: {
    required: { pan: (c) => c.pan },
    optional: [
      (c) => c.lin,
      (c) => c.udyam,
      (c, r) => r.tanCount,
      (c, r) => r.registrationCount,
    ],
  },
  bank: { required: {}, optional: [(c, r) => r.bankAccountCount] },
  portals: { required: {}, optional: [(c, r) => r.portalCount] },
  signatories: { required: {}, optional: [(c, r) => r.signatoryCount] },
  contact: {
    required: {
      contactEmail: (c) => c.contactEmail,
      hrEmail: (c) => c.hrEmail,
      phone: (c) => c.phone,
      primaryContactName: (c) => c.primaryContact?.name,
      primaryContactDesignation: (c) => c.primaryContact?.designation,
    },
    optional: [
      (c) => c.financeEmail,
      (c) => c.payrollEmail,
      (c) => c.alternatePhone,
      (c) => c.website,
      (c) => c.fax,
    ],
  },
  documents: { required: {}, optional: [(c, r) => r.documentCount] },
  // Every Settings field has a default, so the section only counts as
  // started once someone has saved it.
  settings: {
    required: {},
    optional: [(c) => c.settingsSavedAt],
  },
};

export const SECTION_KEYS = Object.keys(SECTION_RULES);

const nonZero = (value) => (typeof value === "number" ? value > 0 : filled(value));

export const getCompanyStatus = (company) =>
  company.companyStatus || (company.isActive === false ? "inactive" : "active");

export const isOperationalStatus = (status) =>
  OPERATIONAL_STATUSES.includes(status);

export const computeProfileStatus = (company, related = {}) => {
  const sections = {};
  let filledTotal = 0;
  let requiredTotal = 0;

  for (const [key, rule] of Object.entries(SECTION_RULES)) {
    const required = typeof rule.required === "function" ? rule.required(company) : rule.required;
    const requiredEntries = Object.entries(required);
    const missing = requiredEntries
      .filter(([, get]) => !nonZero(get(company, related)))
      .map(([field]) => field);

    const filledCount = requiredEntries.length - missing.length;
    const hasOptional = rule.optional.some((get) => nonZero(get(company, related)));
    const attention = related.attention?.[key] || [];

    let status;
    if (filledCount === 0 && !hasOptional) {
      status = "not_started";
    } else if (missing.length > 0 || attention.length > 0) {
      status = "needs_attention";
    } else {
      status = "complete";
    }

    sections[key] = {
      status,
      filled: filledCount,
      total: requiredEntries.length,
      missing,
      issues: attention,
    };

    filledTotal += filledCount;
    requiredTotal += requiredEntries.length;
  }

  return {
    completeness: requiredTotal
      ? Math.round((filledTotal / requiredTotal) * 100)
      : 0,
    filled: filledTotal,
    total: requiredTotal,
    sections,
  };
};

// Shape a company for the API: adds derived status and profile summary.
// `related` comes from companyProfileService.loadProfileRelated().
export const withProfile = (company, related = {}) => {
  const plain = typeof company.toObject === "function" ? company.toObject() : company;

  return {
    ...plain,
    companyStatus: getCompanyStatus(plain),
    profile: computeProfileStatus(plain, related),
  };
};
