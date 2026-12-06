import CompanyDocument from "../models/CompanyDocument.js";
import CompanySignatory from "../models/CompanySignatory.js";
import {
  DATE_FORMATS,
  DSC_PORTALS,
  DSC_TYPES,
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
import { isValidDateStr } from "../../../shared/utils/time.js";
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
import { checkAs } from "../../../shared/validation/fieldRules.js";

// Sections 06 Signatories & DSC, 07 Contact info and 09 Settings.

const fieldErrors = (fields) => {
  const messages = Object.values(fields);
  return Object.assign(
    new Error(messages.length === 1 ? messages[0] : `Please fix ${messages.length} fields before saving.`),
    { statusCode: 400, fields }
  );
};

const text = (value, max = 200) => (typeof value === "string" ? value.trim().slice(0, max) : "");

const dateField = (value, errors, path, message = "Enter a valid date.") => {
  const result = text(value, 10);
  if (result && !isValidDateStr(result)) errors[path] = message;
  return result;
};

// --------------------------------------------------
// 06 Signatories & DSC
// --------------------------------------------------

const DOCUMENT_FIELDS = "category file.originalName file.mimeType file.size createdAt";

const publicSignatory = (signatory) => ({
  _id: signatory._id,
  name: signatory.name,
  designation: signatory.designation,
  din: signatory.din,
  panMasked: signatory.panMasked,
  officialEmail: signatory.officialEmail,
  mobile: signatory.mobile,
  dscType: signatory.dscType,
  dscCertificateNo: signatory.dscCertificateNo,
  dscIssuedOn: signatory.dscIssuedOn,
  dscValidTill: signatory.dscValidTill,
  dscPortals: signatory.dscPortals || [],
  authorisationDocument: signatory.authorisationDocument,
});

const listSignatories = async (companyId) =>
  (
    await CompanySignatory.find({ company: companyId })
      .sort({ createdAt: 1 })
      .populate("authorisationDocument", DOCUMENT_FIELDS)
      .lean()
  ).map(publicSignatory);

export const getSignatorySection = async (companyId) => {
  const company = await findCompanyOr404(companyId);
  return { signatories: await listSignatories(company._id) };
};

const SIGNATORY_AUDIT_FIELDS = {
  name: (s) => s.name,
  designation: (s) => s.designation,
  din: (s) => s.din,
  pan: (s) => s.panMasked,
  officialEmail: (s) => s.officialEmail,
  mobile: (s) => (s.mobile ? maskTail(s.mobile) : ""),
  dscType: (s) => s.dscType,
  dscCertificateNo: (s) => s.dscCertificateNo,
  dscIssuedOn: (s) => s.dscIssuedOn,
  dscValidTill: (s) => s.dscValidTill,
  dscPortals: (s) => s.dscPortals,
  authorisationDocument: (s) => s.authorisationDocument,
};

export const saveSignatorySection = async (companyId, body = {}, userId) => {
  const company = await findCompanyOr404(companyId);
  const input = Array.isArray(body.signatories) ? body.signatories.slice(0, 50) : [];
  const errors = {};

  const rows = input.map((raw = {}, index) => {
    const path = (field) => `signatories.${index}.${field}`;

    const name = text(raw.name, 120);
    if (!name) errors[path("name")] = "Enter the signatory's name.";
    else if (checkAs("fullName", name, "Name")) errors[path("name")] = checkAs("fullName", name, "Name");

    const dscCertificateNo = text(raw.dscCertificateNo, 60).toUpperCase();
    if (checkAs("docNumber", dscCertificateNo, "Certificate no.")) errors[path("dscCertificateNo")] = checkAs("docNumber", dscCertificateNo, "Certificate no.");

    const designation = raw.designation || "director";
    if (!SIGNATORY_DESIGNATIONS.includes(designation)) errors[path("designation")] = "Select a designation.";

    const din = text(raw.din, 20).toUpperCase();
    if (din && !/^\d{8}$/.test(din)) errors[path("din")] = "DIN / DPIN must be 8 digits.";

    const officialEmail = validateEmail(raw.officialEmail);
    if (!officialEmail.ok) errors[path("officialEmail")] = officialEmail.error;

    const mobile = validateMobile(raw.mobile);
    if (!mobile.ok) errors[path("mobile")] = mobile.error;

    const dscType = raw.dscType || "";
    if (dscType && !DSC_TYPES.includes(dscType)) errors[path("dscType")] = "Select the DSC type.";

    const dscIssuedOn = dateField(raw.dscIssuedOn, errors, path("dscIssuedOn"));
    const dscValidTill = dateField(raw.dscValidTill, errors, path("dscValidTill"));
    if (dscIssuedOn && dscValidTill && dscValidTill <= dscIssuedOn) {
      errors[path("dscValidTill")] = "Valid till must be after the issue date.";
    }

    const dscPortals = Array.isArray(raw.dscPortals) ? [...new Set(raw.dscPortals)] : [];
    if (dscPortals.some((portal) => !DSC_PORTALS.includes(portal))) errors[path("dscPortals")] = "Select valid portals.";

    const row = {
      _id: raw._id || undefined,
      name,
      designation,
      din,
      officialEmail: officialEmail.value || "",
      mobile: mobile.value || "",
      dscType,
      dscCertificateNo,
      dscIssuedOn,
      dscValidTill,
      dscPortals,
      authorisationDocument: raw.authorisationDocument || null,
    };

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

    return row;
  });

  Object.assign(
    errors,
    await checkRefs(
      CompanyDocument,
      company._id,
      rows.map((row, index) => ({
        id: row.authorisationDocument,
        path: `signatories.${index}.authorisationDocument`,
        message: "The authorisation document was not found. Upload it again.",
      }))
    ),
    await checkRefs(
      CompanySignatory,
      company._id,
      rows.map((row, index) => ({ id: row._id, path: `signatories.${index}.name` }))
    )
  );

  if (Object.keys(errors).length) throw fieldErrors(errors);

  const changes = await syncChildren(CompanySignatory, company._id, rows, userId);
  await writeAudit(company._id, userId, childAuditEntries("signatory", changes, SIGNATORY_AUDIT_FIELDS, (s) => s.name));

  return { signatories: await listSignatories(company._id), company: await getCompanyResponse(company._id) };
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

  return {
    errors,
    values: { country, currency, timezone, financialYearStartMonth, dateFormat, language, workingDays, description },
  };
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
      },
      after: {
        ...snapshot(company, SETTINGS_FIELDS),
        bankAccountPurposes: purposesOf(company).map((p) => `${p.label}${p.active ? "" : " (disabled)"}`),
      },
      fields: SETTINGS_FIELDS,
    })
  );

  return getCompanyResponse(company._id);
};
