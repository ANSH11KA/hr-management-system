import mongoose from "mongoose";

import Company from "../models/Company.js";
import CompanyAddress from "../models/CompanyAddress.js";
import CompanyTan from "../models/CompanyTan.js";
import CompanyRegistration from "../models/CompanyRegistration.js";
import CompanyDocument from "../models/CompanyDocument.js";
import CompanyBankAccount from "../models/CompanyBankAccount.js";
import CompanyPortal from "../models/CompanyPortal.js";
import CompanySignatory from "../models/CompanySignatory.js";
import Location from "../models/Location.js";
import { withProfile } from "./companyProfileStatus.js";
import { profileStep } from "../../../shared/utils/dbProfiler.js";
import {
  ADDRESS_TYPES,
  COMPANY_STATUSES,
  ENTITY_TYPES,
  EXPIRY_WARNING_DAYS,
  GST_TYPES,
  OPERATIONAL_STATUSES,
  REGISTRATION_STATUSES,
  REGISTRATION_TYPES,
  entityProof,
  proofCategoryMatches,
} from "../utils/companyProfileConstants.js";
import {
  normaliseId,
  validateLin,
  validatePan,
  validatePin,
  validateProofNumber,
  validateStatutoryRegistration,
  validateTan,
  validateUdyam,
} from "../utils/companyValidators.js";
import { isValidDateStr, todayStr } from "../../../shared/utils/time.js";
import { RULES, withLabel } from "../../../shared/validation/fieldRules.js";
import { placeErrors } from "./placeCheck.js";
import { diffEntries, recordEntries, writeAudit } from "./companyAuditService.js";
import { daysUntil, documentDisplayStatus, formatDisplayDate } from "../utils/companyExpiry.js";

// Company Profile sections 01-03: loading, validation and saving.
// Each section saves on its own; required fields do not block a save (the
// section then shows "needs attention"), but invalid values do.

const USER_FIELDS = "name email";

// Never expose file.storedName (the on-disk name) to the client.
export const DOCUMENT_PUBLIC_FIELDS =
  "category number issuedOn expiresOn status file.originalName file.mimeType file.size createdAt";

export const REGISTRATION_LABELS = {
  gstin: "GSTIN",
  pf_establishment: "PF establishment",
  pf_subcode: "PF sub-code",
  esic_employer: "ESIC employer code",
  esic_subcode: "ESIC sub-code",
  pt_ptrc: "PT – PTRC",
  pt_ptec: "PT – PTEC",
  shops_establishment: "Shops & Establishment",
  lwf: "Labour Welfare Fund",
  factory_licence: "Factory licence",
  clra_licence: "CLRA licence",
  other: "Registration",
};

// --------------------------------------------------
// Helpers
// --------------------------------------------------

const httpError = (statusCode, message) => Object.assign(new Error(message), { statusCode });

// 400 with per-field messages ({ "tans.1.tan": "..." }), see middleware/error.js.
const fieldErrors = (fields) => {
  const messages = Object.values(fields);
  const message =
    messages.length === 1 ? messages[0] : `Please fix ${messages.length} fields before saving.`;
  return Object.assign(new Error(message), { statusCode: 400, fields });
};

const isId = (value) => mongoose.Types.ObjectId.isValid(value) && String(value).length === 24;

const text = (value) => (typeof value === "string" ? value.trim() : "");

const daysBetween = (from, to) => daysUntil(to, from);
const formatDate = formatDisplayDate;

export const findCompanyOr404 = async (companyId) => {
  if (!isId(companyId)) throw httpError(400, "Invalid company ID.");
  const company = await Company.findById(companyId);
  if (!company) throw httpError(404, "Company not found.");
  return company;
};

// Checks optional ObjectId references; returns { errors } keyed by path.
export const checkRefs = async (Model, companyId, refs, filter = {}) => {
  const ids = [...new Set(refs.filter(({ id }) => id).map(({ id }) => String(id)))];
  const errors = {};

  for (const { id, path } of refs) {
    if (id && !isId(id)) errors[path] = "Invalid reference.";
  }

  const valid = ids.filter(isId);
  const found = valid.length
    ? await Model.find({ _id: { $in: valid }, company: companyId, ...filter }).select("_id").lean()
    : [];
  const foundIds = new Set(found.map((doc) => String(doc._id)));

  for (const { id, path, message } of refs) {
    if (id && isId(id) && !foundIds.has(String(id))) {
      errors[path] = message || "This item no longer exists. Reload and try again.";
    }
  }

  return errors;
};

// Replaces a company's rows in a child collection with `rows`.
// Rows with _id update that record, rows without are inserted, and records
// missing from `rows` are deleted. Undefined values are $unset.
// Returns { created, updated: [{ before, after }], deleted } for the audit log.
export const syncChildren = async (Model, companyId, rows, userId, { updateOrder } = {}) => {
  const existing = await Model.find({ company: companyId }).lean();
  const existingById = new Map(existing.map((doc) => [String(doc._id), doc]));
  const existingIds = new Set(existingById.keys());
  const changes = { created: [], updated: [], deleted: [] };

  for (const row of rows) {
    if (row._id && !existingIds.has(String(row._id))) {
      throw httpError(409, "Someone else changed this section. Reload it and try again.");
    }
  }

  const kept = new Set(rows.filter((row) => row._id).map((row) => String(row._id)));
  const toDelete = [...existingIds].filter((id) => !kept.has(id));

  try {
    if (toDelete.length) {
      await Model.deleteMany({ company: companyId, _id: { $in: toDelete } });
      changes.deleted = toDelete.map((id) => existingById.get(id));
    }

    const updates = rows.filter((row) => row._id);
    if (updateOrder) updates.sort(updateOrder);

    for (const { _id, ...data } of updates) {
      const $set = { updatedBy: userId };
      const $unset = {};
      for (const [key, value] of Object.entries(data)) {
        if (value === undefined) $unset[key] = "";
        else $set[key] = value;
      }
      await Model.updateOne(
        { _id, company: companyId },
        Object.keys($unset).length ? { $set, $unset } : { $set },
        { runValidators: true }
      );

      const before = existingById.get(String(_id));
      const after = { ...before, ...$set };
      for (const key of Object.keys($unset)) delete after[key];
      changes.updated.push({ before, after });
    }

    const inserts = rows
      .filter((row) => !row._id)
      .map(({ _id, ...data }) => ({ ...data, company: companyId, createdBy: userId, updatedBy: userId }));

    if (inserts.length) {
      const created = await Model.insertMany(inserts);
      changes.created = created.map((doc) => doc.toObject());
    }
  } catch (error) {
    if (error.code === 11000) {
      throw httpError(409, "Two rows have the same number. Remove the duplicate and save again.");
    }
    throw error;
  }

  return changes;
};

// Audit entries for the result of syncChildren.
export const childAuditEntries = (entity, changes, fields, label) => [
  ...changes.created.flatMap((after) => recordEntries({ entity, before: null, after, fields, label })),
  ...changes.updated.flatMap(({ before, after }) => recordEntries({ entity, before, after, fields, label })),
  ...changes.deleted.flatMap((before) => recordEntries({ entity, before, after: null, fields, label })),
];

// Snapshot of plain values before a company save (for the audit diff).
export const snapshot = (company, fields) =>
  Object.fromEntries(fields.map((field) => [field, company.get ? company.get(field) : company[field]]));

// --------------------------------------------------
// Document references
// --------------------------------------------------

// Ids of every CompanyDocument referenced by a Company Profile record.
// CompanyDocument is the only file store (spec §4/08), so these are the
// places that point into it.
export const collectLinkedDocumentIds = async (companies) => {
  const ids = companies.map((company) => company._id);
  const linked = new Set();
  const add = (value) => value && linked.add(String(value._id || value));

  for (const company of companies) {
    add(company.registrationProofDocument);
    add(company.logoDocument);
  }

  if (ids.length === 0) return linked;

  const [tans, registrations, accounts, signatories] = await Promise.all([
    CompanyTan.find({ company: { $in: ids }, document: { $ne: null } }).select("document").lean(),
    CompanyRegistration.find({ company: { $in: ids }, document: { $ne: null } }).select("document").lean(),
    CompanyBankAccount.find({ company: { $in: ids } }).select("proofDocument pendingChange.proofDocument").lean(),
    CompanySignatory.find({ company: { $in: ids }, authorisationDocument: { $ne: null } })
      .select("authorisationDocument")
      .lean(),
  ]);

  for (const tan of tans) add(tan.document);
  for (const registration of registrations) add(registration.document);
  for (const account of accounts) {
    add(account.proofDocument);
    add(account.pendingChange?.proofDocument);
  }
  for (const signatory of signatories) add(signatory.authorisationDocument);

  return linked;
};

// --------------------------------------------------
// Profile status inputs (counts and issues per company)
// --------------------------------------------------

export const loadProfileRelated = async (companies) => {
  const ids = companies.map((company) => company._id);
  const related = new Map(
    companies.map((company) => [
      String(company._id),
      {
        addressCount: 0,
        tanCount: 0,
        registrationCount: 0,
        bankAccountCount: 0,
        portalCount: 0,
        signatoryCount: 0,
        documentCount: 0,
        attention: { basic: [], legal: [], tax: [], bank: [], portals: [], signatories: [], documents: [] },
      },
    ])
  );

  if (ids.length === 0) return related;

  const [addresses, tans, registrations, bankAccounts, portals, signatories, documents, linked] = await Promise.all([
    CompanyAddress.find({ company: { $in: ids } }).select("company type line1 pin country").lean(),
    CompanyTan.aggregate([{ $match: { company: { $in: ids } } }, { $group: { _id: "$company", count: { $sum: 1 } } }]),
    CompanyRegistration.find({ company: { $in: ids } }).select("company type number state validTill status").lean(),
    CompanyBankAccount.find({ company: { $in: ids } })
      .select("company approvalStatus verificationStatus isPrimary accountNumberLast4 approvedAt status pendingChange.action")
      .lean(),
    CompanyPortal.find({ company: { $in: ids } }).select("company portal label status").lean(),
    CompanySignatory.find({ company: { $in: ids } }).select("company name dscValidTill").lean(),
    CompanyDocument.find({ company: { $in: ids }, category: { $ne: "logo" } })
      .select("company category status expiresOn source file.originalName")
      .lean(),
    collectLinkedDocumentIds(companies),
  ]);

  const today = todayStr();
  // Document id -> category, to check each registration proof's category.
  const proofCategories = new Map(documents.map((document) => [String(document._id), document.category]));

  // 06 Signatories: DSC expiring within 30 days or expired.
  for (const signatory of signatories) {
    const entry = related.get(String(signatory.company));
    entry.signatoryCount += 1;
    const days = daysUntil(signatory.dscValidTill, today);
    if (days === null) continue;
    if (days < 0) entry.attention.signatories.push(`${signatory.name}'s DSC expired on ${formatDate(signatory.dscValidTill)}.`);
    else if (days <= EXPIRY_WARNING_DAYS) {
      entry.attention.signatories.push(`${signatory.name}'s DSC expires in ${days} day${days === 1 ? "" : "s"}.`);
    }
  }

  // 08 Documents: expired, expiring, rejected and unlinked section uploads.
  const unlinked = new Map();
  for (const document of documents) {
    const key = String(document.company);
    const entry = related.get(key);
    entry.documentCount += 1;
    const name = document.file?.originalName || "A document";
    const status = documentDisplayStatus(document, today);
    if (status === "expired") entry.attention.documents.push(`${name} expired on ${formatDate(document.expiresOn)}.`);
    else if (status === "expiring") {
      const days = daysUntil(document.expiresOn, today);
      entry.attention.documents.push(`${name} expires in ${days} day${days === 1 ? "" : "s"}.`);
    } else if (status === "rejected") entry.attention.documents.push(`${name} was rejected. Replace or delete it.`);

    if (document.source !== "library" && !linked.has(String(document._id))) {
      unlinked.set(key, (unlinked.get(key) || 0) + 1);
    }
  }
  for (const [key, count] of unlinked) {
    related
      .get(key)
      .attention.documents.push(
        `${count} uploaded file${count === 1 ? " is" : "s are"} not linked to any record. Delete ${count === 1 ? "it" : "them"} or keep as needed.`
      );
  }

  // 04 Bank accounts: pending approvals, unverified or failed verification,
  // and no primary account.
  const approvedCount = new Map();
  for (const account of bankAccounts) {
    const key = String(account.company);
    const entry = related.get(key);
    const label = `Account •••• ${account.accountNumberLast4}`;
    entry.bankAccountCount += 1;

    // Closed accounts need nothing more.
    if (account.status === "closed") continue;

    if (account.approvalStatus === "pending_approval" && account.pendingChange?.action === "close") {
      entry.attention.bank.push(`${label} has a close request waiting for approval.`);
    } else if (account.approvalStatus === "pending_approval") {
      entry.attention.bank.push(`${label} has a change waiting for approval.`);
    } else if (account.approvalStatus === "withdrawn") {
      entry.attention.bank.push(`${label} was withdrawn before approval. Edit and resubmit it, or ignore it.`);
    } else if (account.approvalStatus === "rejected") {
      entry.attention.bank.push(`${label} was rejected. Edit and resubmit it, or ignore it.`);
    }
    if (account.approvedAt && account.verificationStatus === "pending") {
      entry.attention.bank.push(`${label} is not verified yet.`);
    } else if (account.approvedAt && account.verificationStatus === "rejected") {
      entry.attention.bank.push(`${label} failed verification.`);
    }
    if (account.approvedAt) {
      approvedCount.set(key, (approvedCount.get(key) || 0) + (account.isPrimary ? 1000 : 1));
    }
  }
  for (const [key, score] of approvedCount) {
    if (score < 1000) related.get(key).attention.bank.push("No approved account is marked as primary.");
  }

  // 05 Portals.
  for (const portal of portals) {
    const entry = related.get(String(portal.company));
    entry.portalCount += 1;
    const name = portal.label || portal.portal.toUpperCase();
    if (portal.status === "needs_update") entry.attention.portals.push(`${name} login needs an update.`);
    if (portal.status === "pending_verification") entry.attention.portals.push(`${name} login is waiting for verification.`);
  }

  for (const address of addresses) {
    const entry = related.get(String(address.company));
    entry.addressCount += 1;
    if (address.type === "registered") {
      entry.registeredAddress = true;
      const india = !address.country || /^india$/i.test(address.country);
      if (!address.line1 || !address.pin || (india && !validatePin(address.pin).ok)) {
        entry.attention.legal.push("The registered address is incomplete. Check line 1 and the PIN code.");
      }
    }
  }

  for (const entry of related.values()) {
    if (entry.addressCount > 0 && !entry.registeredAddress) entry.registeredAddress = false;
  }

  for (const { _id, count } of tans) related.get(String(_id)).tanCount = count;

  const companyById = new Map(companies.map((company) => [String(company._id), company]));

  for (const registration of registrations) {
    const key = String(registration.company);
    const entry = related.get(key);
    const company = companyById.get(key);
    const label = `${REGISTRATION_LABELS[registration.type] || "Registration"} ${registration.number}`;
    entry.registrationCount += 1;

    if (registration.status === "active" && registration.validTill) {
      const days = daysBetween(today, registration.validTill);
      if (days < 0) {
        entry.attention.tax.push(`${label} expired on ${formatDate(registration.validTill)}.`);
      } else if (days <= EXPIRY_WARNING_DAYS) {
        entry.attention.tax.push(`${label} expires in ${days} day${days === 1 ? "" : "s"}.`);
      }
    }

    if (registration.type === "gstin" && company.pan && registration.number.slice(2, 12) !== company.pan) {
      entry.attention.tax.push(`GSTIN ${registration.number} does not match the company PAN.`);
    }

    // Numbers saved before formats were checked per type.
    if (registration.type !== "gstin" && registration.number) {
      const format = validateStatutoryRegistration(registration.type, registration.number, { state: registration.state });
      if (!format.ok) entry.attention.tax.push(`${label}: ${format.error}`);
    }
  }

  // Values that were valid when saved but no longer fit after the entity
  // type changed.
  for (const company of companies) {
    const entry = related.get(String(company._id));

    const rule = entityProof(company.entityType, company.registrationProofOption);
    if (rule) {
      if (rule.options && !rule.option && (company.registrationNumber || company.registrationProofDocument)) {
        entry.attention.basic.push(
          `Choose which document proves the registration (${rule.options.map((item) => item.label).join(", ")}).`
        );
      } else if (company.registrationNumber) {
        const result = validateProofNumber(company.registrationNumber, rule.number);
        if (!result.ok) entry.attention.basic.push(result.error);
      }

      const proofCategory = proofCategories.get(String(company.registrationProofDocument?._id || company.registrationProofDocument));
      if (proofCategory && !proofCategoryMatches(proofCategory, rule)) {
        entry.attention.basic.push(`The registration proof on file isn't a ${rule.proof.title}. Upload the ${rule.proof.title}.`);
      }
    }

    if (company.pan && company.entityType) {
      const result = validatePan(company.pan, company.entityType);
      if (!result.ok) entry.attention.tax.push(result.error);
    }

    if (company.lin) {
      const result = validateLin(company.lin);
      if (!result.ok) entry.attention.tax.push(result.error);
    }
  }

  return related;
};

// --------------------------------------------------
// Address migration (old embedded Company.address)
// --------------------------------------------------

const EMBEDDED_FIELDS = ["addressLine1", "addressLine2", "city", "state", "postalCode"];

// Copies the old embedded address into a Registered office CompanyAddress
// if the company has no CompanyAddress yet. Idempotent and safe under
// parallel requests: the write is an upsert keyed on { company, type:
// "registered" } with $setOnInsert, backed by the unique_registered_address
// partial index, so at most one registered address can ever be created.
// The embedded field is left in place. Once done, Company.addressMigratedAt
// is set and later calls return without a query, so a company whose
// addresses were all removed later doesn't get the old address back.
// Works on a mongoose document or a lean object.
export const needsAddressMigration = (company) =>
  !company.addressMigratedAt && EMBEDDED_FIELDS.some((field) => text(company.address?.[field]));

const markAddressMigrated = (company) =>
  Company.updateOne({ _id: company._id, addressMigratedAt: null }, { $set: { addressMigratedAt: new Date() } });

export const migrateEmbeddedAddress = async (company, userId = null) => {
  if (!needsAddressMigration(company)) return false;
  const embedded = company.address || {};

  // Already has addresses (migrated earlier, or entered in the Legal section).
  if (await CompanyAddress.exists({ company: company._id })) {
    await markAddressMigrated(company);
    return false;
  }

  try {
    const result = await CompanyAddress.findOneAndUpdate(
      { company: company._id, type: "registered" },
      {
        $setOnInsert: {
          company: company._id,
          type: "registered",
          line1: text(embedded.addressLine1),
          line2: text(embedded.addressLine2),
          city: text(embedded.city),
          state: text(embedded.state),
          pin: text(embedded.postalCode).replace(/\s+/g, ""),
          country: text(embedded.country) || "India",
          migratedFromEmbedded: true,
          createdBy: userId,
          updatedBy: userId,
        },
      },
      { upsert: true, includeResultMetadata: true, returnDocument: "after" }
    );
    await markAddressMigrated(company);
    return Boolean(result.lastErrorObject?.upserted);
  } catch (error) {
    // Two upserts raced on the unique index; the other one inserted it.
    if (error.code === 11000) {
      await markAddressMigrated(company);
      return false;
    }
    throw error;
  }
};

// --------------------------------------------------
// Company responses
// --------------------------------------------------

const COMPANY_POPULATE = [
  { path: "updatedBy", select: USER_FIELDS, options: { lean: true } },
  { path: "registrationProofDocument", select: DOCUMENT_PUBLIC_FIELDS, options: { lean: true } },
  { path: "logoDocument", select: DOCUMENT_PUBLIC_FIELDS, options: { lean: true } },
];

// The company with its profile status. Round trips: the company, then the
// populated references and every profile input together (all by company
// id, all indexed). options.migrateFor: a user id; copies the old embedded
// address first when the company still needs it (GET company).
export const getCompanyResponse = async (companyId, { migrateFor } = {}) => {
  if (!isId(companyId)) throw httpError(400, "Invalid company ID.");

  const company = await profileStep("company", () => Company.findById(companyId).lean());
  if (!company) throw httpError(404, "Company not found.");

  if (migrateFor !== undefined && needsAddressMigration(company)) {
    await profileStep("migrateEmbeddedAddress", () => migrateEmbeddedAddress(company, migrateFor));
  }

  // loadProfileRelated gets a copy: populate replaces the ids on `company`
  // while it runs.
  const [, related] = await Promise.all([
    profileStep("populate", () => Company.populate(company, COMPANY_POPULATE)),
    profileStep("loadProfileRelated", () => loadProfileRelated([{ ...company }])),
  ]);
  return withProfile(company, related.get(String(company._id)));
};

export const listCompaniesWithProfile = async (filter) => {
  const companies = await Company.find(filter).sort({ name: 1 }).limit(200).lean();
  const related = await loadProfileRelated(companies);
  return companies.map((company) => withProfile(company, related.get(String(company._id))));
};

// --------------------------------------------------
// 01 Basic info
// --------------------------------------------------

export const saveBasicSection = async (companyId, body = {}, userId) => {
  const company = await findCompanyOr404(companyId);
  const errors = {};

  const name = text(body.name);
  if (!name) errors.name = "Enter the display name.";
  else if (name.length > 180) errors.name = "Display name must not exceed 180 characters.";
  else if (withLabel(RULES.orgName, "Display name").check(name)) errors.name = withLabel(RULES.orgName, "Display name").check(name);

  const entityType = body.entityType;
  if (!ENTITY_TYPES.includes(entityType)) errors.entityType = "Select the type of entity.";

  // Proof and number rules follow the entity type (ENTITY_PROOF).
  const rule = entityProof(entityType, text(body.registrationProofOption));
  const option = text(body.registrationProofOption);
  if (rule?.options && option && !rule.option) {
    errors.registrationProofOption = "Choose which document proves the registration.";
  }

  // Without a valid entity type the entityType error already blocks the save.
  const registration = rule ? validateProofNumber(body.registrationNumber, rule.number) : { ok: true, value: "" };
  if (!registration.ok) errors.registrationNumber = registration.error;

  // A proof filed under another category (e.g. a Certificate of
  // Incorporation after switching to Partnership) doesn't count. "other"
  // is tolerated: proofs uploaded before the rules existed were filed so.
  if (rule?.proof && isId(body.registrationProofDocument)) {
    const proof = await CompanyDocument.findOne({ _id: body.registrationProofDocument, company: company._id })
      .select("category")
      .lean();
    if (proof && !proofCategoryMatches(proof.category, rule)) {
      errors.registrationProofDocument = `The file on record isn't a ${rule.proof.title}. Upload the ${rule.proof.title}.`;
    }
  }

  const companyStatus = body.companyStatus || "active";
  if (!COMPANY_STATUSES.includes(companyStatus)) errors.companyStatus = "Select a valid company status.";

  Object.assign(
    errors,
    await checkRefs(CompanyDocument, company._id, [
      {
        id: body.registrationProofDocument,
        path: "registrationProofDocument",
        message: "The registration proof was not found. Upload it again.",
      },
    ]),
    await checkRefs(
      CompanyDocument,
      company._id,
      [{ id: body.logoDocument, path: "logoDocument", message: "The logo was not found. Upload it again." }],
      { category: "logo" }
    )
  );

  if (Object.keys(errors).length) throw fieldErrors(errors);

  const before = snapshot(company, BASIC_AUDIT_FIELDS);

  Object.assign(company, {
    name,
    entityType,
    registrationNumber: registration.value || "",
    companyStatus,
    // Other org modules filter on isActive.
    isActive: OPERATIONAL_STATUSES.includes(companyStatus),
    registrationProofDocument: body.registrationProofDocument || null,
    registrationProofOption: rule?.option || "",
    logoDocument: body.logoDocument || null,
    updatedBy: userId,
  });

  await company.save();
  await writeAudit(
    company._id,
    userId,
    diffEntries({
      entity: "company",
      entityId: company._id,
      entityLabel: "Basic info",
      before,
      after: snapshot(company, BASIC_AUDIT_FIELDS),
      fields: BASIC_AUDIT_FIELDS,
    })
  );
  return getCompanyResponse(company._id);
};

const BASIC_AUDIT_FIELDS = [
  "name",
  "entityType",
  "registrationNumber",
  "companyStatus",
  "registrationProofDocument",
  "registrationProofOption",
  "logoDocument",
];

// --------------------------------------------------
// 02 Legal & addresses
// --------------------------------------------------

const ADDRESS_LIMITS = { line1: 200, line2: 200, country: 100, state: 100, district: 100, locality: 100, city: 100 };
const ADDRESS_COPY_FIELDS = ["line1", "line2", "country", "state", "district", "locality", "city", "pin"];
const LEGAL_AUDIT_FIELDS = ["legalName", "tradeName", "incorporationDate"];
const TAX_AUDIT_FIELDS = ["pan", "lin", "udyam"];
const TAN_AUDIT_FIELDS = ["tan", "deductionPoint", "location", "status", "document"];
const REGISTRATION_AUDIT_FIELDS = ["type", "number", "state", "location", "gstType", "validFrom", "validTill", "status", "document"];

export const getLegalSection = async (companyId, userId) => {
  const company = await findCompanyOr404(companyId);
  await migrateEmbeddedAddress(company, userId);

  const addresses = await CompanyAddress.find({ company: company._id })
    .sort({ createdAt: 1 })
    .lean();

  // Registered office first.
  addresses.sort((a, b) => (b.type === "registered") - (a.type === "registered"));
  return { addresses };
};

export const saveLegalSection = async (companyId, body = {}, userId) => {
  const company = await findCompanyOr404(companyId);
  const errors = {};

  const legalName = text(body.legalName);
  if (legalName.length > 200) errors.legalName = "Legal name must not exceed 200 characters.";
  else if (withLabel(RULES.orgName, "Legal name").check(legalName)) errors.legalName = withLabel(RULES.orgName, "Legal name").check(legalName);

  const tradeName = text(body.tradeName);
  if (tradeName.length > 200) errors.tradeName = "Trade name must not exceed 200 characters.";
  else if (withLabel(RULES.orgName, "Trade name").check(tradeName)) errors.tradeName = withLabel(RULES.orgName, "Trade name").check(tradeName);

  const incorporationDate = text(body.incorporationDate);
  if (incorporationDate) {
    if (!isValidDateStr(incorporationDate)) errors.incorporationDate = "Enter a valid date.";
    else if (incorporationDate > todayStr()) errors.incorporationDate = "Date of incorporation cannot be in the future.";
  }

  const input = Array.isArray(body.addresses) ? body.addresses : [];
  if (input.length > 30) errors.addresses = "A company can have at most 30 addresses.";

  const gstinIds = new Set(
    (await CompanyRegistration.find({ company: company._id, type: "gstin" }).select("_id").lean()).map((item) => String(item._id))
  );

  const rows = input.slice(0, 30).map((raw = {}, index) => {
    const path = (field) => `addresses.${index}.${field}`;
    const row = { _id: raw._id || undefined };

    row.type = raw.type;
    if (!ADDRESS_TYPES.includes(row.type)) errors[path("type")] = "Select the address type.";

    for (const [field, max] of Object.entries(ADDRESS_LIMITS)) {
      row[field] = text(raw[field]);
      if (row[field].length > max) errors[path(field)] = `Must not exceed ${max} characters.`;
    }
    row.country = row.country || "India";

    row.sameAsRegistered = row.type === "corporate" && raw.sameAsRegistered === true;

    // Optional GSTIN: one of this company's GSTIN registrations.
    row.gstRegistration = null;
    if (raw.gstRegistration) {
      if (gstinIds.has(String(raw.gstRegistration))) row.gstRegistration = String(raw.gstRegistration);
      else errors[path("gstRegistration")] = "That GSTIN isn't one of this company's registrations.";
    }

    if (!row.sameAsRegistered) {
      if (!row.line1) errors[path("line1")] = "Enter address line 1.";

      const pinInput = text(raw.pin);
      if (!pinInput) {
        errors[path("pin")] = "Enter the PIN code.";
      } else if (/^india$/i.test(row.country)) {
        const pin = validatePin(pinInput);
        if (pin.ok) row.pin = pin.value;
        else errors[path("pin")] = pin.error;
      } else if (!/^[A-Za-z0-9 -]{3,12}$/.test(pinInput)) {
        errors[path("pin")] = "Enter a valid postal code.";
      } else {
        row.pin = pinInput.toUpperCase();
      }

      // Shared rules: address lines, and place fields (letters only, except
      // names from the PIN directory).
      for (const field of ["line1", "line2"]) {
        const message = row[field] && !errors[path(field)] ? withLabel(RULES.address, field === "line1" ? "Address line 1" : "Address line 2").check(row[field]) : "";
        if (message) errors[path(field)] = message;
      }
      for (const [field, message] of Object.entries(placeErrors(row))) {
        if (!errors[path(field)]) errors[path(field)] = message;
      }
    }

    if (raw._id && !isId(raw._id)) errors[path("type")] = "Invalid address reference.";
    return row;
  });

  const registered = rows.filter((row) => row.type === "registered");
  if (rows.length > 0 && registered.length !== 1) {
    errors.addresses =
      registered.length === 0
        ? "Mark one address as the Registered office."
        : "Only one address can be the Registered office.";
  }

  // "Same as registered office": copy the registered address fields.
  for (const row of rows.filter((item) => item.sameAsRegistered)) {
    if (registered[0]) for (const field of ADDRESS_COPY_FIELDS) row[field] = registered[0][field];
  }

  if (Object.keys(errors).length) throw fieldErrors(errors);

  const before = snapshot(company, LEGAL_AUDIT_FIELDS);
  company.legalName = legalName;
  company.tradeName = tradeName;
  company.incorporationDate = incorporationDate;
  company.updatedBy = userId;
  await company.save();

  // Move "registered" away from an old row before giving it to another.
  const changes = await syncChildren(CompanyAddress, company._id, rows, userId, {
    updateOrder: (a, b) => (a.type === "registered") - (b.type === "registered"),
  });

  await writeAudit(company._id, userId, [
    ...diffEntries({
      entity: "company",
      entityId: company._id,
      entityLabel: "Legal & addresses",
      before,
      after: snapshot(company, LEGAL_AUDIT_FIELDS),
      fields: LEGAL_AUDIT_FIELDS,
    }),
    ...childAuditEntries("address", changes, [...ADDRESS_COPY_FIELDS, "type", "sameAsRegistered", "gstRegistration"], (a) => a.type),
  ]);

  return {
    company: await getCompanyResponse(company._id),
    ...(await getLegalSection(company._id, userId)),
  };
};

// --------------------------------------------------
// 03 Tax & registrations
// --------------------------------------------------

export const getTaxSection = async (companyId) => {
  const company = await findCompanyOr404(companyId);

  const [tans, registrations] = await Promise.all([
    CompanyTan.find({ company: company._id })
      .sort({ createdAt: 1 })
      .populate("document", DOCUMENT_PUBLIC_FIELDS)
      .populate("location", "name code")
      .lean(),
    CompanyRegistration.find({ company: company._id })
      .sort({ type: 1, createdAt: 1 })
      .populate("document", DOCUMENT_PUBLIC_FIELDS)
      .populate("location", "name code")
      .lean(),
  ]);

  return { tans, registrations };
};

const optionalDate = (value, path, errors) => {
  const date = text(value);
  if (date && !isValidDateStr(date)) errors[path] = "Enter a valid date.";
  return date;
};

export const saveTaxSection = async (companyId, body = {}, userId) => {
  const company = await findCompanyOr404(companyId);
  const errors = {};

  const pan = validatePan(body.pan, company.entityType);
  if (!pan.ok) errors.pan = pan.error;

  const linCheck = validateLin(body.lin);
  if (!linCheck.ok) errors.lin = linCheck.error;
  const lin = linCheck.ok ? linCheck.value : normaliseId(body.lin);

  const udyam = validateUdyam(body.udyam);
  if (!udyam.ok) errors.udyam = udyam.error;

  const refs = { locations: [], documents: [] };

  // TANs
  const tanInput = Array.isArray(body.tans) ? body.tans.slice(0, 50) : [];
  const seenTans = new Map();
  const tans = tanInput.map((raw = {}, index) => {
    const path = (field) => `tans.${index}.${field}`;
    const result = validateTan(raw.tan);
    if (!result.ok) errors[path("tan")] = result.error;
    else if (!result.value) errors[path("tan")] = "Enter the TAN.";
    else if (seenTans.has(result.value)) errors[path("tan")] = "This TAN is already listed.";
    else seenTans.set(result.value, index);

    const deductionPoint = text(raw.deductionPoint);
    if (deductionPoint.length > 120) errors[path("deductionPoint")] = "Must not exceed 120 characters.";
    else if (withLabel(RULES.address, "Deduction point").check(deductionPoint)) errors[path("deductionPoint")] = withLabel(RULES.address, "Deduction point").check(deductionPoint);

    const status = raw.status || "active";
    if (!REGISTRATION_STATUSES.includes(status)) errors[path("status")] = "Select a valid status.";

    refs.locations.push({ id: raw.location || null, path: path("location") });
    refs.documents.push({ id: raw.document || null, path: path("document") });

    return {
      _id: raw._id || undefined,
      tan: result.value || "",
      deductionPoint,
      location: raw.location || null,
      status,
      document: raw.document || null,
    };
  });

  // Statutory registrations
  const registrationInput = Array.isArray(body.registrations) ? body.registrations.slice(0, 200) : [];
  const seenRegistrations = new Set();
  const registrations = registrationInput.map((raw = {}, index) => {
    const path = (field) => `registrations.${index}.${field}`;
    const type = raw.type;
    if (!REGISTRATION_TYPES.includes(type)) errors[path("type")] = "Select the registration type.";

    let number = text(raw.number).toUpperCase().replace(/\s+/g, " ");
    let state = text(raw.state);

    if (!number) {
      errors[path("number")] = "Enter the registration number.";
    } else {
      // Format per type (shared companyValidators.validateStatutoryRegistration).
      const result = validateStatutoryRegistration(type, number, { state, pan: pan.ok ? pan.value : "" });
      if (result.ok) {
        number = result.value;
        if (type === "gstin") state = result.stateName;
      } else {
        errors[path("number")] = result.error;
      }
    }

    const key = `${type}:${number}`;
    if (number && seenRegistrations.has(key)) errors[path("number")] = "This registration is already listed.";
    seenRegistrations.add(key);

    if (state.length > 100) errors[path("state")] = "Must not exceed 100 characters.";
    else if (withLabel(RULES.place, "State").check(state)) errors[path("state")] = withLabel(RULES.place, "State").check(state);

    let gstType;
    if (type === "gstin") {
      gstType = raw.gstType || "regular";
      if (!GST_TYPES.includes(gstType)) errors[path("gstType")] = "Select a valid GST type.";
    }

    const validFrom = optionalDate(raw.validFrom, path("validFrom"), errors);
    const validTill = optionalDate(raw.validTill, path("validTill"), errors);
    if (validFrom && validTill && validTill < validFrom) {
      errors[path("validTill")] = "Valid till must be on or after valid from.";
    }

    const status = raw.status || "active";
    if (!REGISTRATION_STATUSES.includes(status)) errors[path("status")] = "Select a valid status.";

    refs.locations.push({ id: raw.location || null, path: path("location") });
    refs.documents.push({ id: raw.document || null, path: path("document") });

    return {
      _id: raw._id || undefined,
      type,
      number,
      state,
      location: raw.location || null,
      gstType,
      validFrom,
      validTill,
      status,
      document: raw.document || null,
    };
  });

  Object.assign(
    errors,
    await checkRefs(Location, company._id, refs.locations.map((ref) => ({
      ...ref,
      message: "This location doesn't belong to the company.",
    }))),
    await checkRefs(CompanyDocument, company._id, refs.documents.map((ref) => ({
      ...ref,
      message: "This certificate was not found. Upload it again.",
    })))
  );

  if (Object.keys(errors).length) throw fieldErrors(errors);

  const before = snapshot(company, TAX_AUDIT_FIELDS);
  company.pan = pan.value;
  company.lin = lin;
  company.udyam = udyam.value;
  company.updatedBy = userId;
  await company.save();

  const tanChanges = await syncChildren(CompanyTan, company._id, tans, userId);
  const registrationChanges = await syncChildren(CompanyRegistration, company._id, registrations, userId);

  await writeAudit(company._id, userId, [
    ...diffEntries({
      entity: "company",
      entityId: company._id,
      entityLabel: "Tax & registrations",
      before,
      after: snapshot(company, TAX_AUDIT_FIELDS),
      fields: TAX_AUDIT_FIELDS,
    }),
    ...childAuditEntries("tan", tanChanges, TAN_AUDIT_FIELDS, (t) => t.tan),
    ...childAuditEntries(
      "registration",
      registrationChanges,
      REGISTRATION_AUDIT_FIELDS,
      (r) => `${REGISTRATION_LABELS[r.type] || "Registration"} ${r.number}`
    ),
  ]);

  return {
    company: await getCompanyResponse(company._id),
    ...(await getTaxSection(company._id)),
  };
};
