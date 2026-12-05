// The nine Company Profile sections (spec §4). `key` is the URL segment
// (/organization/company/:companyId/:section) and matches the section keys
// returned by the server in company.profile.sections.

export const COMPANY_SECTIONS = [
  {
    key: "basic",
    title: "Basic info",
    description: "Display name, type of entity, registration number and proof.",
  },
  {
    key: "legal",
    title: "Legal & addresses",
    description: "Legal name, date of incorporation and company addresses.",
  },
  {
    key: "tax",
    title: "Tax & registrations",
    description: "PAN, TAN and statutory registrations such as GST, PF, ESIC and PT.",
  },
  {
    key: "bank",
    title: "Bank accounts",
    description: "Company bank accounts. Changes need a second person's approval.",
  },
  {
    key: "portals",
    title: "Portal credentials",
    description: "Government portal logins. Passwords are never stored here.",
  },
  {
    key: "signatories",
    title: "Signatories & DSC",
    description: "Authorised signatories and their digital signature certificates.",
  },
  {
    key: "contact",
    title: "Contact info",
    description: "Official mailboxes, phone numbers and the primary contact.",
  },
  {
    key: "documents",
    title: "Documents",
    description: "Every company document in one place. Other sections link here.",
  },
  {
    key: "settings",
    title: "Settings",
    description: "Locale, currency, financial year and working days.",
  },
].map((section, index) => ({
  ...section,
  index,
  number: String(index + 1).padStart(2, "0"),
}));

export const DEFAULT_SECTION = COMPANY_SECTIONS[0].key;

export const findSection = (key) =>
  COMPANY_SECTIONS.find((section) => section.key === key) || null;

export const companySectionPath = (companyId, sectionKey = DEFAULT_SECTION) =>
  `/organization/company/${companyId}/${sectionKey}`;

// Section status codes from the server (spec §1 status icon rules).
export const SECTION_STATUS_LABELS = {
  complete: "Complete",
  needs_attention: "Needs attention",
  not_started: "Not started",
};

// Field names reported in profile.sections[key].missing, for display.
export const FIELD_LABELS = {
  name: "Display name",
  entityType: "Type of entity",
  registrationNumber: "Registration number",
  registrationProof: "Registration proof",
  legalName: "Legal name",
  incorporationDate: "Date of incorporation",
  registeredAddress: "Registered address",
  pan: "PAN",
  contactEmail: "Official email",
  hrEmail: "HR email",
  phone: "Official phone",
  primaryContactName: "Primary contact name",
  primaryContactDesignation: "Primary contact designation",
};
