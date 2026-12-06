import fs from "fs";
import mongoose from "mongoose";

import CompanyDocument from "../models/CompanyDocument.js";
import { wrap } from "../../../shared/utils/wrap.js";
import { isValidDateStr } from "../../../shared/utils/time.js";
import { DOCUMENT_CATEGORIES } from "../utils/companyProfileConstants.js";
import {
  findCompanyOr404,
  getCompanyResponse,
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
import * as bankService from "../services/companyBankService.js";
import { getPortalSection, savePortalSection } from "../services/companyPortalService.js";
import { listAudit, writeAudit } from "../services/companyAuditService.js";
import { lookupIfsc } from "../services/ifscLookup.js";
import { lookupPin } from "../services/pincodeService.js";
import { localitiesFor } from "../services/localityService.js";
import * as documentService from "../services/companyDocumentService.js";
import { COMPANY_DOCUMENT_DIR } from "../services/companyDocumentService.js";
import * as sectionsService from "../services/companySectionsService.js";
import * as dscService from "../services/companyDscService.js";
import { BANKS, BANK_LIST_VERSION } from "../utils/indianBanks.js";

// --------------------------------------------------
// 06 Signatories, 07 Contact, 09 Settings
// --------------------------------------------------

export const getSignatories = wrap(async (req, res) => {
  res.json(await sectionsService.getSignatorySection(req.params.id));
});

export const saveSignatories = wrap(async (req, res) => {
  const result = await sectionsService.saveSignatorySection(req.params.id, req.body, req.user._id);
  res.json({ message: "Signatories saved.", ...result });
});

// DSC secrets and custody (companyDscService).
export const revealDscSecret = wrap(async (req, res) => {
  res.json(await dscService.revealDscSecret(req.params.id, req.params.dscId, req.body || {}, req.user));
});

export const clearDscDownloadKey = wrap(async (req, res) => {
  res.json({ message: "Download key cleared.", dsc: await dscService.clearDownloadKey(req.params.id, req.params.dscId, req.user._id) });
});

export const issueDsc = wrap(async (req, res) => {
  const dsc = await dscService.issueDsc(req.params.id, req.params.dscId, req.body?.employeeId, req.user);
  res.json({ message: "DSC issued. The employee must accept it in My DSCs.", dsc });
});

export const cancelDscIssue = wrap(async (req, res) => {
  res.json({ message: "Issue cancelled. The DSC is back in the box.", dsc: await dscService.cancelDscIssue(req.params.id, req.params.dscId, req.user) });
});

export const acceptDscReturn = wrap(async (req, res) => {
  res.json({ message: "Return accepted. The DSC is back in the box.", dsc: await dscService.acceptDscReturn(req.params.id, req.params.dscId, req.user) });
});

// My DSCs (the employee; identity from the request).
export const myDscs = wrap(async (req, res) => {
  res.json(await dscService.listMyDscs(req.employee));
});

export const acceptMyDsc = wrap(async (req, res) => {
  res.json({ message: "DSC accepted.", dsc: await dscService.acceptDscIssue(req.params.dscId, req.employee, req.user) });
});

export const declineMyDsc = wrap(async (req, res) => {
  res.json({ message: "DSC declined.", dsc: await dscService.declineDscIssue(req.params.dscId, req.employee, req.user) });
});

export const returnMyDsc = wrap(async (req, res) => {
  res.json({ message: "Return sent. HR will accept it once the DSC is back in its slot.", dsc: await dscService.returnDsc(req.params.dscId, req.employee, req.user) });
});

export const saveContact = wrap(async (req, res) => {
  const company = await sectionsService.saveContactSection(req.params.id, req.body, req.user._id);
  res.json({ message: "Contact info saved.", company });
});

export const saveSettings = wrap(async (req, res) => {
  const company = await sectionsService.saveSettingsSection(req.params.id, req.body, req.user._id);
  res.json({ message: "Settings saved.", company });
});

// --------------------------------------------------
// 04 Bank accounts, 05 Portals, audit log, IFSC
// --------------------------------------------------

export const getBankAccounts = wrap(async (req, res) => {
  res.json({ accounts: await bankService.listBankAccounts(req.params.id) });
});

export const createBankAccount = wrap(async (req, res) => {
  const account = await bankService.createBankAccount(req.params.id, req.body, req.user._id);
  res.status(201).json({ message: "Account submitted for approval.", account, company: await getCompanyResponse(req.params.id) });
});

export const updateBankAccount = wrap(async (req, res) => {
  const account = await bankService.updateBankAccount(req.params.id, req.params.accountId, req.body, req.user._id);
  res.json({ message: "Change submitted for approval.", account, company: await getCompanyResponse(req.params.id) });
});

export const withdrawBankRequest = wrap(async (req, res) => {
  const account = await bankService.withdrawBankRequest(req.params.id, req.params.accountId, req.user._id);
  res.json({ message: "Request withdrawn.", account, company: await getCompanyResponse(req.params.id) });
});

export const closeBankAccount = wrap(async (req, res) => {
  const account = await bankService.requestCloseBankAccount(req.params.id, req.params.accountId, req.user._id, req.body);
  res.json({ message: "Close request submitted for approval.", account, company: await getCompanyResponse(req.params.id) });
});

export const approveBankAccount = wrap(async (req, res) => {
  const account = await bankService.approveBankAccount(req.params.id, req.params.accountId, req.user._id);
  res.json({ message: "Account approved.", account, company: await getCompanyResponse(req.params.id) });
});

export const rejectBankAccount = wrap(async (req, res) => {
  const account = await bankService.rejectBankAccount(req.params.id, req.params.accountId, req.user._id, req.body?.reason);
  res.json({ message: "Change rejected.", account, company: await getCompanyResponse(req.params.id) });
});

export const verifyBankAccount = wrap(async (req, res) => {
  const account = await bankService.verifyBankAccountManually(req.params.id, req.params.accountId, req.user._id, req.body);
  res.json({ message: account.verificationStatus === "verified" ? "Account marked verified." : "Verification marked failed.", account, company: await getCompanyResponse(req.params.id) });
});

export const getPortals = wrap(async (req, res) => {
  res.json(await getPortalSection(req.params.id, req.user._id));
});

export const savePortals = wrap(async (req, res) => {
  const result = await savePortalSection(req.params.id, req.body, req.user._id);
  res.json({ message: "Portal credentials saved.", ...result, company: await getCompanyResponse(req.params.id) });
});

export const getAuditLog = wrap(async (req, res) => {
  const company = await findCompanyOr404(req.params.id);
  res.json(await listAudit(company._id, { before: req.query.before, limit: req.query.limit }));
});

export const ifscLookup = wrap(async (req, res) => {
  res.json(await lookupIfsc(req.params.ifsc));
});

// GET /organization/banks: the bundled list of Indian banks and their
// codes (Razorpay's IFSC dataset); cached by the browser for a day.
export const listBanks = (req, res) => {
  res.set("Cache-Control", "private, max-age=86400");
  res.json({ version: BANK_LIST_VERSION, banks: BANKS });
};

// GET /organization/pincode/:pin: state, districts and post offices from
// the bundled PIN directory.
export const pincodeLookup = wrap(async (req, res) => {
  res.json(lookupPin(req.params.pin));
});

// GET /organization/pincode/:pin/localities: Locality suggestions (post
// offices, localities saved for the PIN, LGD places), at most 200.
export const pincodeLocalities = wrap(async (req, res) => {
  res.json(await localitiesFor(req.params.pin));
});

// Company Profile section endpoints (sections 01-03) and the company
// document store. Routes: routes/index.js, "ORGANIZATION — COMPANY PROFILE".

export { COMPANY_DOCUMENT_DIR };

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

export const getDocuments = wrap(async (req, res) => {
  res.json({ documents: await documentService.listDocuments(req.params.id) });
});

export const updateDocument = wrap(async (req, res) => {
  const document = await documentService.updateDocument(req.params.id, req.params.documentId, req.body, req.user._id);
  res.json({ message: "Document updated.", document: documentService.publicDocument(document), company: await getCompanyResponse(req.params.id) });
});

export const reviewDocument = wrap(async (req, res) => {
  const document = await documentService.reviewDocument(req.params.id, req.params.documentId, req.body, req.user._id);
  res.json({
    message: document.status === "verified" ? "Document verified." : document.status === "rejected" ? "Document rejected." : "Review cleared.",
    document: documentService.publicDocument(document),
    company: await getCompanyResponse(req.params.id),
  });
});

export const deleteDocument = wrap(async (req, res) => {
  const company = await documentService.deleteDocument(req.params.id, req.params.documentId, req.user._id);
  res.json({ message: "Document deleted.", company });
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
    if (category === "signatory_photo" && !IMAGE_TYPES.includes(file.mimetype)) {
      throw badRequest("The photograph must be a JPG, PNG or WEBP image.");
    }

    const number = typeof req.body.number === "string" ? req.body.number.trim().toUpperCase() : "";
    if (number.length > 60) throw badRequest("Document number must not exceed 60 characters.");

    const dates = {};
    for (const field of ["issuedOn", "expiresOn"]) {
      const value = typeof req.body[field] === "string" ? req.body[field].trim() : "";
      if (value && !isValidDateStr(value)) throw badRequest("Enter valid dates for the document.");
      dates[field] = value;
    }

    if (dates.issuedOn && dates.expiresOn && dates.expiresOn <= dates.issuedOn) {
      throw badRequest("The expiry date must be after the issue date.");
    }

    const document = await CompanyDocument.create({
      company: company._id,
      category,
      number,
      ...dates,
      // 08 Documents uploads are kept for their own sake; everything else is
      // an attachment of another section.
      source: req.body.source === "library" ? "library" : "section",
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

    await writeAudit(company._id, req.user._id, [
      {
        entity: "document",
        entityId: document._id,
        entityLabel: document.file.originalName,
        action: "create",
        field: "category",
        oldValue: "",
        newValue: category,
      },
    ]);

    res.status(201).json({
      message: "File uploaded.",
      document: documentService.publicDocument(document, { linked: false }),
    });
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
