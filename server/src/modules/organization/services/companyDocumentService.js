import mongoose from "mongoose";

import Company from "../models/Company.js";
import CompanyDocument from "../models/CompanyDocument.js";
import { DOCUMENT_CATEGORIES } from "../utils/companyProfileConstants.js";
import { documentDisplayStatus } from "../utils/companyExpiry.js";
import { isValidDateStr, todayStr } from "../../../shared/utils/time.js";
import { removeUploadedFile, resolveUploadPath } from "../../../middleware/uploadFactory.js";
import { collectLinkedDocumentIds, findCompanyOr404, getCompanyResponse } from "./companyProfileService.js";
import { diffEntries, writeAudit } from "./companyAuditService.js";
import { checkAs } from "../../../shared/validation/fieldRules.js";

// 08 Documents (spec §4/08): the single file store. Other sections only
// hold ids into it. A document that another record references cannot be
// deleted; section uploads that nothing references are "Not linked".

export const COMPANY_DOCUMENT_DIR = "company-documents";

const httpError = (statusCode, message) => Object.assign(new Error(message), { statusCode });

const fieldErrors = (fields) => {
  const messages = Object.values(fields);
  return Object.assign(
    new Error(messages.length === 1 ? messages[0] : `Please fix ${messages.length} fields before saving.`),
    { statusCode: 400, fields }
  );
};

const isId = (value) => mongoose.Types.ObjectId.isValid(value) && String(value).length === 24;

export const publicDocument = (document, { linked, today = todayStr() } = {}) => ({
  _id: document._id,
  category: document.category,
  number: document.number,
  issuedOn: document.issuedOn,
  expiresOn: document.expiresOn,
  status: document.status,
  displayStatus: documentDisplayStatus(document, today),
  reviewNote: document.reviewNote || "",
  reviewedBy: document.reviewedBy || null,
  reviewedAt: document.reviewedAt || null,
  source: document.source || "section",
  linked: linked === undefined ? undefined : linked,
  // Uploaded from another section and no longer referenced.
  notLinked: linked === false && document.source !== "library",
  uploadedBy: document.uploadedBy || null,
  createdAt: document.createdAt,
  file: {
    originalName: document.file?.originalName,
    mimeType: document.file?.mimeType,
    size: document.file?.size,
  },
});

export const listDocuments = async (companyId) => {
  const company = await findCompanyOr404(companyId);
  const [documents, linked] = await Promise.all([
    CompanyDocument.find({ company: company._id })
      .sort({ createdAt: -1 })
      .populate("uploadedBy", "name")
      .populate("reviewedBy", "name")
      .lean(),
    collectLinkedDocumentIds([company]),
  ]);
  const today = todayStr();
  return documents.map((document) => publicDocument(document, { linked: linked.has(String(document._id)), today }));
};

const loadDocument = async (companyId, documentId) => {
  const company = await findCompanyOr404(companyId);
  if (!isId(documentId)) throw httpError(400, "Invalid document ID.");
  const document = await CompanyDocument.findOne({ _id: documentId, company: company._id });
  if (!document) throw httpError(404, "Document not found.");
  return { company, document };
};

const AUDIT_FIELDS = ["category", "number", "issuedOn", "expiresOn"];

export const updateDocument = async (companyId, documentId, body = {}, userId) => {
  const { company, document } = await loadDocument(companyId, documentId);
  const errors = {};

  const category = body.category ?? document.category;
  if (!DOCUMENT_CATEGORIES.includes(category) || (category === "logo") !== (document.category === "logo")) {
    errors.category = "Select a valid document type.";
  }

  const number = typeof body.number === "string" ? body.number.trim().toUpperCase() : document.number;
  if (number.length > 60) errors.number = "Must not exceed 60 characters.";
  else if (number && checkAs("docNumber", number, "Number")) errors.number = checkAs("docNumber", number, "Number");

  const dates = {};
  for (const field of ["issuedOn", "expiresOn"]) {
    const value = typeof body[field] === "string" ? body[field].trim() : document[field] || "";
    if (value && !isValidDateStr(value)) errors[field] = "Enter a valid date.";
    dates[field] = value;
  }
  if (dates.issuedOn && dates.expiresOn && dates.expiresOn <= dates.issuedOn) {
    errors.expiresOn = "Expiry must be after the issue date.";
  }

  if (Object.keys(errors).length) throw fieldErrors(errors);

  const before = document.toObject();
  Object.assign(document, { category, number, ...dates, updatedBy: userId });
  await document.save();

  await writeAudit(
    company._id,
    userId,
    diffEntries({
      entity: "document",
      entityId: document._id,
      entityLabel: document.file.originalName,
      before,
      after: document.toObject(),
      fields: AUDIT_FIELDS,
    })
  );

  return document;
};

export const UPLOADER_REVIEW_MESSAGE = "You uploaded this document, so someone else has to verify or reject it.";

// Pure, tested: the uploader can't review their own document.
export const assertCanReviewDocument = (document, userId) => {
  const uploader = document.uploadedBy?._id || document.uploadedBy;
  if (uploader && userId && String(uploader) === String(userId)) throw httpError(403, UPLOADER_REVIEW_MESSAGE);
};

export const reviewDocument = async (companyId, documentId, body = {}, userId) => {
  const { company, document } = await loadDocument(companyId, documentId);
  assertCanReviewDocument(document, userId);
  const status = body.status;
  if (!["verified", "rejected", "pending"].includes(status)) throw httpError(400, "Choose verified, rejected or pending.");

  const note = typeof body.note === "string" ? body.note.trim().slice(0, 300) : "";
  if (status === "rejected" && !note) throw fieldErrors({ note: "Say why the document is rejected." });

  const before = document.status;
  Object.assign(document, {
    status,
    reviewNote: status === "pending" ? "" : note,
    reviewedBy: status === "pending" ? null : userId,
    reviewedAt: status === "pending" ? null : new Date(),
    updatedBy: userId,
  });
  await document.save();

  await writeAudit(company._id, userId, [
    {
      entity: "document",
      entityId: document._id,
      entityLabel: document.file.originalName,
      action: status === "pending" ? "update" : status === "verified" ? "verify" : "reject",
      field: "status",
      oldValue: before,
      newValue: note ? `${status}: ${note}` : status,
    },
  ]);

  return document;
};

export const deleteDocument = async (companyId, documentId, userId) => {
  const { company, document } = await loadDocument(companyId, documentId);

  // Re-read the company: its own references count too.
  const fresh = await Company.findById(company._id).select("registrationProofDocument logoDocument").lean();
  const linked = await collectLinkedDocumentIds([fresh]);
  if (linked.has(String(document._id))) {
    throw httpError(409, "This document is used by another section. Remove it there first.");
  }

  await CompanyDocument.deleteOne({ _id: document._id, company: company._id });

  const filePath = resolveUploadPath(COMPANY_DOCUMENT_DIR, document.file.storedName);
  if (filePath) await removeUploadedFile({ path: filePath });

  await writeAudit(company._id, userId, [
    {
      entity: "document",
      entityId: document._id,
      entityLabel: document.file.originalName,
      action: "delete",
      field: "file",
      oldValue: document.file.originalName,
      newValue: "",
    },
  ]);

  return getCompanyResponse(company._id);
};
