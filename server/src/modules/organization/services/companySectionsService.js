import CompanyDocument from "../models/CompanyDocument.js";
import CompanySignatory from "../models/CompanySignatory.js";
import {
  DATE_FORMATS,
  LANGUAGES,
  SIGNATORY_DESIGNATIONS,
} from "../utils/companyProfileConstants.js";
import {
  validateEmail,
  validateMobile,
  validatePhone,
  validateSignatoryPan,
  validateWebsite,
} from "../utils/companyValidators.js";
import { encryptSecret, maskTail } from "../../../shared/utils/secretField.js";
import {
  checkRefs,
  childAuditEntries,
  findCompanyOr404,
  getCompanyResponse,
  snapshot,
  syncChildren,
} from "./companyProfileService.js";
import { diffEntries, writeAudit } from "./companyAuditService.js";
import { normaliseBankPurposes, purposesOf } from "../utils/bankPurposes.js";
import { clearanceItemsOf, normaliseClearanceItems } from "../../employees/services/exitClearanceRules.js";
import { checkAs } from "../../../shared/validation/fieldRules.js";
import { aadhaarLast4From, maskAadhaar } from "../../employees/utils/aadhaar.js";
import { dscSecretsConfigured } from "../../../shared/utils/dscSecret.js";
import {
  checkDscChanges,
  dscPortalOptionsOf,
  legacyDscOf,
  listDscsBySignatory,
  normaliseDsc,
  normaliseDscPortals,
  syncDscs,
} from "./companyDscService.js";

// Sections 06 Signatories & DSC, 07 Contact info and 09 Settings.

const fieldErrors = (fields) => {
  const messages = Object.values(fields);
  return Object.assign(
    new Error(messages.length === 1 ? messages[0] : `Please fix ${messages.length} fields before saving.`),
    { statusCode: 400, fields }
  );
};

const text = (value, max = 200) => (typeof value === "string" ? value.trim().slice(0, max) : "");

// --------------------------------------------------
// 06 Signatories & DSC
// --------------------------------------------------

const DOCUMENT_FIELDS = "category file.originalName file.mimeType file.size createdAt";

const publicSignatory = (signatory, dscs = []) => ({
  _id: signatory._id,
  name: signatory.name,
  designation: signatory.designation,
  din: signatory.din,
  panMasked: signatory.panMasked,
  officialEmail: signatory.officialEmail,
  mobile: signatory.mobile,
  photoDocument: signatory.photoDocument || null,
  aadhaarMasked: maskAadhaar(signatory.aadhaarLast4),
  aadhaarDocument: signatory.aadhaarDocument || null,
  authorisationDocument: signatory.authorisationDocument,
  // One or more; a signatory saved before DSCs were separate shows its
  // older single DSC, carried over at the next save (slot no. needed).
  dscs: dscs.length ? dscs : [legacyDscOf(signatory)].filter(Boolean),
});

const listSignatories = async (companyId) => {
  const [signatories, dscs] = await Promise.all([
    CompanySignatory.find({ company: companyId })
      .sort({ createdAt: 1 })
      .populate("authorisationDocument", DOCUMENT_FIELDS)
      .populate("photoDocument", DOCUMENT_FIELDS)
      .populate("aadhaarDocument", DOCUMENT_FIELDS)
      .lean(),
    listDscsBySignatory(companyId),
  ]);
  return signatories.map((signatory) => publicSignatory(signatory, dscs.get(String(signatory._id)) || []));
};

export const getSignatorySection = async (companyId) => {
  const company = await findCompanyOr404(companyId);
  return {
    signatories: await listSignatories(company._id),
    dscPortalOptions: dscPortalOptionsOf(company),
    dscSecretsAvailable: dscSecretsConfigured(),
  };
};

const SIGNATORY_AUDIT_FIELDS = {
  name: (s) => s.name,
  designation: (s) => s.designation,
  din: (s) => s.din,
  pan: (s) => s.panMasked,
  officialEmail: (s) => s.officialEmail,
  mobile: (s) => (s.mobile ? maskTail(s.mobile) : ""),
  photoDocument: (s) => s.photoDocument,
  aadhaar: (s) => maskAadhaar(s.aadhaarLast4),
  aadhaarDocument: (s) => s.aadhaarDocument,
  authorisationDocument: (s) => s.authorisationDocument,
};

// The older single-DSC fields, removed once the signatory's DSCs are saved
// as CompanyDsc documents (undefined: syncChildren unsets them).
const LEGACY_DSC_UNSET = { dscType: undefined, dscCertificateNo: undefined, dscIssuedOn: undefined, dscValidTill: undefined, dscPortals: undefined };

export const saveSignatorySection = async (companyId, body = {}, userId) => {
  const company = await findCompanyOr404(companyId);
  const input = Array.isArray(body.signatories) ? body.signatories.slice(0, 50) : [];
  const errors = {};

  // The company's own DSC portal names (sent with the section).
  const currentPortals = Array.isArray(company.dscPortalOptions) ? company.dscPortalOptions.map(({ key, label }) => ({ key, label })) : [];
  const portalsInUse = new Set(input.flatMap((raw) => (Array.isArray(raw?.dscs) ? raw.dscs.flatMap((dsc) => dsc?.portals || []) : [])).map(String));
  const portalChange = body.dscPortalOptions !== undefined ? normaliseDscPortals(body.dscPortalOptions, currentPortals, portalsInUse) : null;
  if (portalChange) Object.assign(errors, portalChange.errors);
  const portalKeys = new Set(dscPortalOptionsOf({ dscPortalOptions: portalChange ? portalChange.values : currentPortals }).map((item) => item.key));

  const dscGroups = [];
  const rows = input.map((raw = {}, index) => {
    const path = (field) => `signatories.${index}.${field}`;

    const name = text(raw.name, 120);
    if (!name) errors[path("name")] = "Enter the signatory's name.";
    else if (checkAs("fullName", name, "Name")) errors[path("name")] = checkAs("fullName", name, "Name");

    const designation = raw.designation || "director";
    if (!SIGNATORY_DESIGNATIONS.includes(designation)) errors[path("designation")] = "Select a designation.";

    const din = text(raw.din, 20).toUpperCase();
    if (din && !/^\d{8}$/.test(din)) errors[path("din")] = "DIN / DPIN must be 8 digits.";

    const officialEmail = validateEmail(raw.officialEmail);
    if (!officialEmail.ok) errors[path("officialEmail")] = officialEmail.error;

    const mobile = validateMobile(raw.mobile);
    if (!mobile.ok) errors[path("mobile")] = mobile.error;

    const row = {
      _id: raw._id || undefined,
      name,
      designation,
      din,
      officialEmail: officialEmail.value || "",
      mobile: mobile.value || "",
      photoDocument: raw.photoDocument || null,
      aadhaarDocument: raw.aadhaarDocument || null,
      authorisationDocument: raw.authorisationDocument || null,
      ...LEGACY_DSC_UNSET,
    };

    // Aadhaar: only the last 4 digits are kept. A full number is checked
    // (Verhoeff) and dropped; blank keeps the stored one; clearAadhaar removes it.
    const aadhaar = aadhaarLast4From(raw.aadhaar);
    if (aadhaar.error) errors[path("aadhaar")] = aadhaar.error;
    else if (aadhaar.last4) row.aadhaarLast4 = aadhaar.last4;
    else if (raw.clearAadhaar || !raw._id) row.aadhaarLast4 = "";

    // PAN: blank keeps the stored one (the client only has the masked form).
    const pan = validateSignatoryPan(raw.pan, designation);
    if (!pan.ok) errors[path("pan")] = pan.error;
    else if (pan.value) {
      row.panEncrypted = encryptSecret(pan.value);
      row.panMasked = maskTail(pan.value);
    } else if (raw.clearPan || !raw._id) {
      row.panEncrypted = "";
      row.panMasked = "";
    }

    // DSCs: at least one per signatory.
    const dscInput = Array.isArray(raw.dscs) ? raw.dscs.slice(0, 20) : [];
    if (!dscInput.length) errors[path("dscs")] = "Add at least one DSC for this signatory.";
    const dscs = dscInput.map((rawDsc, dscIndex) => {
      const dscPath = `signatories.${index}.dscs.${dscIndex}`;
      const { row: dscRow, errors: dscErrors } = normaliseDsc(rawDsc, { portalKeys });
      for (const [field, message] of Object.entries(dscErrors)) errors[`${dscPath}.${field}`] = message;
      return { row: dscRow, path: dscPath };
    });
    dscGroups.push({ index, signatoryId: row._id || null, signatoryName: name, dscs });

    return row;
  });

  if (Object.values(dscGroups).some((group) => group.dscs.some(({ row }) => Object.keys(row.secrets).length)) && !dscSecretsConfigured()) {
    errors.signatories = "DSC secrets can't be saved: DSC_SECRET_KEY isn't set on the server. Leave the token password, e-KYC PIN and download key blank, or ask your administrator.";
  }

  const existingSignatories = await CompanySignatory.find({ company: company._id }).select("_id").lean();
  const keptIds = new Set(rows.filter((row) => row._id).map((row) => String(row._id)));
  const deletedSignatoryIds = existingSignatories.map((item) => String(item._id)).filter((id) => !keptIds.has(id));

  Object.assign(
    errors,
    await checkRefs(
      CompanyDocument,
      company._id,
      rows.flatMap((row, index) => [
        { id: row.authorisationDocument, path: `signatories.${index}.authorisationDocument`, message: "The authorisation document was not found. Upload it again." },
        { id: row.photoDocument, path: `signatories.${index}.photoDocument`, message: "The photograph was not found. Upload it again." },
        { id: row.aadhaarDocument, path: `signatories.${index}.aadhaarDocument`, message: "The Aadhaar card was not found. Upload it again." },
      ])
    ),
    await checkRefs(
      CompanySignatory,
      company._id,
      rows.map((row, index) => ({ id: row._id, path: `signatories.${index}.name` }))
    ),
    await checkDscChanges(company._id, dscGroups, deletedSignatoryIds)
  );

  if (Object.keys(errors).length) throw fieldErrors(errors);

  const changes = await syncChildren(CompanySignatory, company._id, rows, userId);

  // New signatories get their ids in insert order.
  let created = 0;
  for (const group of dscGroups) {
    if (!group.signatoryId) group.signatoryId = changes.created[created++]?._id;
  }
  const dscAudit = await syncDscs(company._id, dscGroups, userId);

  const portalAudit = [];
  if (portalChange) {
    const before = currentPortals.map((item) => item.label).join(", ");
    const after = portalChange.values.map((item) => item.label).join(", ");
    company.dscPortalOptions = portalChange.values;
    company.updatedBy = userId;
    await company.save();
    if (before !== after) portalAudit.push({ entity: "company", entityId: company._id, entityLabel: "DSC portals", action: "update", field: "dscPortalOptions", oldValue: before, newValue: after });
  }

  await writeAudit(company._id, userId, [
    ...childAuditEntries("signatory", changes, SIGNATORY_AUDIT_FIELDS, (s) => s.name),
    ...dscAudit,
    ...portalAudit,
  ]);

  const refreshed = await findCompanyOr404(company._id);
  return {
    signatories: await listSignatories(company._id),
    dscPortalOptions: dscPortalOptionsOf(refreshed),
    dscSecretsAvailable: dscSecretsConfigured(),
    company: await getCompanyResponse(company._id),
  };
};

// --------------------------------------------------
// 07 Contact info
// --------------------------------------------------

const CONTACT_FIELDS = [
  "contactEmail",
  "hrEmail",
  "financeEmail",
  "payrollEmail",
  "phone",
  "alternatePhone",
  "website",
  "fax",
  "primaryContact.name",
  "primaryContact.designation",
];

export const saveContactSection = async (companyId, body = {}, userId) => {
  const company = await findCompanyOr404(companyId);
  const errors = {};
  const values = {};

  for (const field of ["contactEmail", "hrEmail", "financeEmail", "payrollEmail"]) {
    const result = validateEmail(body[field]);
    if (!result.ok) errors[field] = result.error;
    else values[field] = result.value;
  }

  for (const field of ["phone", "alternatePhone", "fax"]) {
    const result = validatePhone(body[field]);
    if (!result.ok) errors[field] = result.error;
    else values[field] = result.value;
  }

  const website = validateWebsite(body.website);
  if (!website.ok) errors.website = website.error;
  else values.website = website.value;

  const primaryName = text(body.primaryContact?.name, 120);
  const primaryDesignation = text(body.primaryContact?.designation, 120);
  if (checkAs("fullName", primaryName, "Name")) errors.primaryName = checkAs("fullName", primaryName, "Name");
  if (checkAs("designation", primaryDesignation, "Designation")) errors.primaryDesignation = checkAs("designation", primaryDesignation, "Designation");

  if (Object.keys(errors).length) throw fieldErrors(errors);

  const before = snapshot(company, CONTACT_FIELDS);
  Object.assign(company, values);
  company.set("primaryContact.name", primaryName);
  company.set("primaryContact.designation", primaryDesignation);
  company.updatedBy = userId;
  await company.save();

  await writeAudit(
    company._id,
    userId,
    diffEntries({
      entity: "company",
      entityId: company._id,
      entityLabel: "Contact info",
      before,
      after: snapshot(company, CONTACT_FIELDS),
      fields: CONTACT_FIELDS,
    })
  );

  return getCompanyResponse(company._id);
};

// --------------------------------------------------
// 09 Settings
// --------------------------------------------------

const SETTINGS_FIELDS = [
  "country",
  "currency",
  "timezone",
  "financialYearStartMonth",
  "dateFormat",
  "language",
  "workingDays",
  "description",
  "bankAccountPurposes",
  "optionalHolidaysPerYear",
  "exitClearanceItems",
  "helpRequestAlwaysReview",
  "darDeadlineTime",
  "performanceCycle",
];

const isIndia = (country) => /^(india|in|ind)$/i.test(String(country || "").trim());

const isTimeZone = (value) => {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return true;
  } catch {
    return false;
  }
};

// Financial year end month (1-12) for a start month.
export const financialYearEndMonth = (startMonth) => ((Number(startMonth) + 10) % 12) + 1;

// Settings rules, pure so they can be tested.
export const normaliseSettings = (body = {}) => {
  const errors = {};

  const country = text(body.country, 60) || "India";
  const currency = text(body.currency, 10).toUpperCase() || "INR";
  if (!/^[A-Z]{3}$/.test(currency)) errors.currency = "Use a 3-letter currency code, e.g. INR.";

  const timezone = text(body.timezone, 60) || "Asia/Kolkata";
  if (!isTimeZone(timezone)) errors.timezone = "Select a valid time zone.";

  // Indian entities follow the April-March financial year.
  let financialYearStartMonth = Number(body.financialYearStartMonth ?? 4);
  if (isIndia(country)) financialYearStartMonth = 4;
  else if (!Number.isInteger(financialYearStartMonth) || financialYearStartMonth < 1 || financialYearStartMonth > 12) {
    errors.financialYearStartMonth = "Select the month the financial year starts.";
  }

  const dateFormat = body.dateFormat || "DD/MM/YYYY";
  if (!DATE_FORMATS.includes(dateFormat)) errors.dateFormat = "Select a date format.";

  const language = body.language || "en";
  if (!LANGUAGES.includes(language)) errors.language = "Select a language.";

  // Same format as existing data: JavaScript weekdays, 0 = Sunday … 6 = Saturday.
  const rawDays = Array.isArray(body.workingDays) ? body.workingDays : [];
  const workingDays = [...new Set(rawDays.map(Number))].sort((a, b) => a - b);
  if (workingDays.some((day) => !Number.isInteger(day) || day < 0 || day > 6)) {
    errors.workingDays = "Working days must be weekdays.";
  } else if (workingDays.length === 0) {
    errors.workingDays = "Select at least one working day.";
  }

  const description = typeof body.description === "string" ? body.description.trim() : "";
  if (description.length > 2000) errors.description = "Must not exceed 2000 characters.";

  const values = { country, currency, timezone, financialYearStartMonth, dateFormat, language, workingDays, description };

  // Optional holidays an employee may choose per year: only when sent
  // (older clients don't send it).
  if (body.optionalHolidaysPerYear !== undefined) {
    const quota = Number(body.optionalHolidaysPerYear);
    if (body.optionalHolidaysPerYear === "" || !Number.isInteger(quota) || quota < 0 || quota > 30) {
      errors.optionalHolidaysPerYear = "Enter a whole number from 0 to 30.";
    } else {
      values.optionalHolidaysPerYear = quota;
    }
  }

  // Help requests always reviewed by a manager: only when sent.
  if (body.helpRequestAlwaysReview !== undefined) {
    if (typeof body.helpRequestAlwaysReview !== "boolean") errors.helpRequestAlwaysReview = "Choose yes or no.";
    else values.helpRequestAlwaysReview = body.helpRequestAlwaysReview;
  }

  // DAR deadline time the next day: only when sent.
  if (body.darDeadlineTime !== undefined) {
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(String(body.darDeadlineTime))) errors.darDeadlineTime = "Enter a time as HH:MM, e.g. 11:00.";
    else values.darDeadlineTime = body.darDeadlineTime;
  }

  // Performance review cycle: only when sent.
  if (body.performanceCycle !== undefined) {
    if (!["monthly", "quarterly"].includes(body.performanceCycle)) errors.performanceCycle = "Choose monthly or quarterly.";
    else values.performanceCycle = body.performanceCycle;
  }

  return { errors, values };
};

export const saveSettingsSection = async (companyId, body = {}, userId) => {
  const company = await findCompanyOr404(companyId);
  const { errors, values } = normaliseSettings(body);
  // Bank account purposes: only when sent (older clients don't).
  if (body.bankAccountPurposes !== undefined) {
    const purposes = normaliseBankPurposes(body.bankAccountPurposes, purposesOf(company));
    Object.assign(errors, purposes.errors);
    values.bankAccountPurposes = purposes.values;
  }
  // Exit clearance checklist: likewise only when sent.
  if (body.exitClearanceItems !== undefined) {
    const items = normaliseClearanceItems(body.exitClearanceItems, clearanceItemsOf(company));
    Object.assign(errors, items.errors);
    values.exitClearanceItems = items.values;
  }
  if (Object.keys(errors).length) throw fieldErrors(errors);

  const before = snapshot(company, SETTINGS_FIELDS);
  Object.assign(company, values, { settingsSavedAt: new Date(), updatedBy: userId });
  await company.save();

  await writeAudit(
    company._id,
    userId,
    diffEntries({
      entity: "company",
      entityId: company._id,
      entityLabel: "Settings",
      before: {
        ...before,
        workingDays: [...(before.workingDays || [])],
        bankAccountPurposes: purposesOf({ bankAccountPurposes: before.bankAccountPurposes }).map((p) => `${p.label}${p.active ? "" : " (disabled)"}`),
        exitClearanceItems: clearanceItemsOf({ exitClearanceItems: before.exitClearanceItems }).map((p) => `${p.label}${p.active ? "" : " (disabled)"}`),
      },
      after: {
        ...snapshot(company, SETTINGS_FIELDS),
        bankAccountPurposes: purposesOf(company).map((p) => `${p.label}${p.active ? "" : " (disabled)"}`),
        exitClearanceItems: clearanceItemsOf(company).map((p) => `${p.label}${p.active ? "" : " (disabled)"}`),
      },
      fields: SETTINGS_FIELDS,
    })
  );

  return getCompanyResponse(company._id);
};
