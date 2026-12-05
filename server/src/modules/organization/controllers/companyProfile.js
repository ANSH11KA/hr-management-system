import fs from "fs";
import mongoose from "mongoose";

import CompanyDocument from "../models/CompanyDocument.js";
import { wrap } from "../../../shared/utils/wrap.js";
import { isValidDateStr } from "../../../shared/utils/time.js";
import { DOCUMENT_CATEGORIES } from "../utils/companyProfileConstants.js";
import {
  findCompanyOr404,
  getLegalSection,
  getTaxSection,
  saveBasicSection,
  saveLegalSection,
  saveTaxSection,
} from "../services/companyProfileService.js";
import {
  removeUploadedFile,
  resolveUploadPath,
} from "../../../middleware/uploadFactory.js";

// Company Profile section endpoints (sections 01-03) and the company
// document store. Routes: routes/index.js, "ORGANIZATION — COMPANY PROFILE".

export const COMPANY_DOCUMENT_DIR = "company-documents";

const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];

const badRequest = (message) => Object.assign(new Error(message), { statusCode: 400 });

// --------------------------------------------------
// Sections
// --------------------------------------------------

export const saveBasic = wrap(async (req, res) => {
  const company = await saveBasicSection(req.params.id, req.body, req.user._id);
  res.json({ message: "Basic info saved.", company });
});

export const getLegal = wrap(async (req, res) => {
  res.json(await getLegalSection(req.params.id, req.user._id));
});

export const saveLegal = wrap(async (req, res) => {
  const result = await saveLegalSection(req.params.id, req.body, req.user._id);
  res.json({ message: "Legal & addresses saved.", ...result });
});

export const getTax = wrap(async (req, res) => {
  res.json(await getTaxSection(req.params.id));
});

export const saveTax = wrap(async (req, res) => {
  const result = await saveTaxSection(req.params.id, req.body, req.user._id);
  res.json({ message: "Tax & registrations saved.", ...result });
});

// --------------------------------------------------
// Documents (single file store for the company profile)
// --------------------------------------------------

const publicDocument = (doc) => ({
  _id: doc._id,
  category: doc.category,
  number: doc.number,
  issuedOn: doc.issuedOn,
  expiresOn: doc.expiresOn,
  status: doc.status,
  createdAt: doc.createdAt,
  file: {
    originalName: doc.file.originalName,
    mimeType: doc.file.mimeType,
    size: doc.file.size,
  },
});

export const uploadDocument = wrap(async (req, res) => {
  const file = req.file;

  try {
    if (!file) throw badRequest("Choose a file to upload.");

    const company = await findCompanyOr404(req.params.id);
    const { category } = req.body;

    if (!DOCUMENT_CATEGORIES.includes(category)) throw badRequest("Select a valid document type.");
    if (category === "logo" && !IMAGE_TYPES.includes(file.mimetype)) {
      throw badRequest("The logo must be a JPG, PNG or WEBP image.");
    }

    const number = typeof req.body.number === "string" ? req.body.number.trim().toUpperCase() : "";
    if (number.length > 60) throw badRequest("Document number must not exceed 60 characters.");

    const dates = {};
    for (const field of ["issuedOn", "expiresOn"]) {
      const value = typeof req.body[field] === "string" ? req.body[field].trim() : "";
      if (value && !isValidDateStr(value)) throw badRequest("Enter valid dates for the document.");
      dates[field] = value;
    }

    const document = await CompanyDocument.create({
      company: company._id,
      category,
      number,
      ...dates,
      file: {
        storedName: file.filename,
        // Multer decodes the name as latin1; restore UTF-8.
        originalName: Buffer.from(file.originalname, "latin1").toString("utf8").slice(0, 200),
        mimeType: file.mimetype,
        size: file.size,
      },
      uploadedBy: req.user._id,
      createdBy: req.user._id,
      updatedBy: req.user._id,
    });

    res.status(201).json({ message: "File uploaded.", document: publicDocument(document) });
  } catch (error) {
    await removeUploadedFile(file);
    throw error;
  }
});

export const downloadDocument = wrap(async (req, res) => {
  const { id, documentId } = req.params;

  if (!mongoose.Types.ObjectId.isValid(id) || !mongoose.Types.ObjectId.isValid(documentId)) {
    return res.status(400).json({ message: "Invalid document ID." });
  }

  const document = await CompanyDocument.findOne({ _id: documentId, company: id }).lean();
  if (!document) return res.status(404).json({ message: "Document not found." });

  const filePath = resolveUploadPath(COMPANY_DOCUMENT_DIR, document.file.storedName);
  if (!filePath) return res.status(404).json({ message: "Document not found." });

  try {
    await fs.promises.access(filePath, fs.constants.R_OK);
  } catch {
    return res.status(404).json({ message: "The file for this document is missing." });
  }

  const safeName = encodeURIComponent(document.file.originalName || "document");
  res.setHeader("Content-Type", document.file.mimeType || "application/octet-stream");
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("Content-Disposition", `inline; filename*=UTF-8''${safeName}`);
  return res.sendFile(filePath);
});
