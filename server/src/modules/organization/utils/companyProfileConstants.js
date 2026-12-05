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
