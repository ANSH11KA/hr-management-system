import mongoose from "mongoose";

import CompanyBankAccount from "../models/CompanyBankAccount.js";
import CompanyDocument from "../models/CompanyDocument.js";
import CompanyRegistration from "../models/CompanyRegistration.js";
import { ACCOUNT_TYPES } from "../utils/companyProfileConstants.js";
import { allowedPurposeKeys } from "../utils/bankPurposes.js";
import { findBank, ifscBankMatch, ifscBankMessage } from "../utils/indianBanks.js";
import { lookupIfsc as defaultLookupIfsc } from "./ifscLookup.js";
import { checkAs } from "../../../shared/validation/fieldRules.js";
import { validateIfsc } from "../utils/companyValidators.js";
import { decryptSecret, encryptSecret, hashSecret, maskTail } from "../../../shared/utils/secretField.js";
import { findCompanyOr404 } from "./companyProfileService.js";
import { writeAudit } from "./companyAuditService.js";
import { verifyBankAccount } from "./pennyDrop.js";
import { logger } from "../../../shared/utils/logger.js";

// Company bank accounts with maker-checker (spec §4/04, §7).
//
//   submit (create/edit)  -> approvalStatus "pending_approval", the request in
//                            pendingChange; live details unchanged
//   approve               -> needs organization.company.approve (route) and
//                            approver !== requestedBy (here); applies the
//                            request; changed numbers need re-verification
//   reject                -> drops the request
//   verify                -> manual penny-drop result until a provider exists
//
// Full account numbers never leave the server.

const httpError = (statusCode, message) => Object.assign(new Error(message), { statusCode });

const fieldErrors = (fields) => {
  const messages = Object.values(fields);
  return Object.assign(
    new Error(messages.length === 1 ? messages[0] : `Please fix ${messages.length} fields before submitting.`),
    { statusCode: 400, fields }
  );
};

const isId = (value) => mongoose.Types.ObjectId.isValid(value) && String(value).length === 24;
const text = (value) => (typeof value === "string" ? value.trim() : "");
const sameId = (a, b) => Boolean(a) && Boolean(b) && String(a._id || a) === String(b._id || b);

// Detail fields a request can change (pendingChange keys).
const DETAIL_FIELDS = [
  "serialNo",
  "gstRegistration",
  "holderName",
  "accountNumberEncrypted",
  "accountNumberLast4",
  "accountNumberHash",
  "ifsc",
  "ifscUnconfirmed",
  "bankName",
  "branch",
  "accountType",
  "purposes",
  "isPrimary",
  "proofDocument",
];

// Fields shown in the audit log (the number only as •••• 1234).
const AUDIT_FIELDS = {
  serialNo: (a) => a.serialNo,
  gstRegistration: (a) => a.gstRegistration,
  holderName: (a) => a.holderName,
  accountNumber: (a) => (a.accountNumberLast4 ? maskTail(a.accountNumberLast4) : ""),
  ifsc: (a) => a.ifsc,
  bankName: (a) => a.bankName,
  branch: (a) => a.branch,
  accountType: (a) => a.accountType,
  purposes: (a) => a.purposes,
  isPrimary: (a) => (a.isPrimary === undefined ? undefined : a.isPrimary ? "Yes" : "No"),
  proofDocument: (a) => a.proofDocument,
};

const accountLabel = (account) =>
  [account.bankName || account.ifsc, account.accountNumberLast4 && maskTail(account.accountNumberLast4)]
    .filter(Boolean)
    .join(" ");

const DOCUMENT_FIELDS = "category file.originalName file.mimeType file.size createdAt";
const USER_FIELDS = "name";
const GST_FIELDS = "number state status";

// --------------------------------------------------
// Public shape (no full or encrypted numbers)
// --------------------------------------------------

const publicDetails = (details) => {
  if (!details) return null;
  const result = {};
  for (const field of ["serialNo", "gstRegistration", "holderName", "ifsc", "ifscUnconfirmed", "bankName", "branch", "accountType", "purposes", "isPrimary", "proofDocument"]) {
    if (details[field] !== undefined) result[field] = details[field];
  }
  if (details.accountNumberLast4) {
    result.accountNumberLast4 = details.accountNumberLast4;
    result.accountNumberMasked = maskTail(details.accountNumberLast4);
  }
  if (details.action) result.action = details.action;
  if (details.closeReason) result.closeReason = details.closeReason;
  return result;
};

export const publicAccount = (account) => ({
  _id: account._id,
  ...publicDetails(account),
  isPrimary: Boolean(account.isPrimary),
  purposes: account.purposes || [],
  serialNo: account.serialNo || "",
  gstRegistration: account.gstRegistration || null,
  // Saved before serial numbers and GSTINs were required: both are asked
  // for at the next edit.
  missing: [!account.serialNo && "serialNo", !account.gstRegistration && "gstRegistration"].filter(Boolean),
  verificationStatus: account.verificationStatus,
  verificationMethod: account.verificationMethod,
  verificationNote: account.verificationNote,
  verifiedBy: account.verifiedBy,
  verifiedAt: account.verifiedAt,
  approvalStatus: account.approvalStatus,
  pendingChange: publicDetails(account.pendingChange),
  requestedBy: account.requestedBy,
  requestedAt: account.requestedAt,
  approvedBy: account.approvedBy,
  approvedAt: account.approvedAt,
  rejectedBy: account.rejectedBy,
  rejectedAt: account.rejectedAt,
  rejectionReason: account.rejectionReason,
  // A new account that has never been approved.
  isNew: !account.approvedAt,
  status: account.status || "active",
  closeReason: account.closeReason || "",
  closeRequestedBy: account.closeRequestedBy || null,
  closedBy: account.closedBy || null,
  closedAt: account.closedAt || null,
});

export const listBankAccounts = async (companyId) => {
  const company = await findCompanyOr404(companyId);
  const accounts = await CompanyBankAccount.find({ company: company._id })
    .sort({ isPrimary: -1, createdAt: 1 })
    .populate("proofDocument", DOCUMENT_FIELDS)
    .populate("pendingChange.proofDocument", DOCUMENT_FIELDS)
    .populate("gstRegistration", GST_FIELDS)
    .populate("pendingChange.gstRegistration", GST_FIELDS)
    .populate("requestedBy", USER_FIELDS)
    .populate("approvedBy", USER_FIELDS)
    .populate("rejectedBy", USER_FIELDS)
    .populate("verifiedBy", USER_FIELDS)
    .populate("closedBy", USER_FIELDS)
    .populate("closeRequestedBy", USER_FIELDS)
    .lean();
  return accounts.map(publicAccount);
};

const getPublicAccount = async (companyId, accountId) =>
  (await listBankAccounts(companyId)).find((account) => String(account._id) === String(accountId));

// --------------------------------------------------
// Maker-checker rule (pure, tested)
// --------------------------------------------------

export const MAKER_CHECKER_MESSAGE = "You submitted this change, so someone else has to approve or reject it.";

// The person who submitted the latest change can't approve, reject or
// verify it. requestedBy stays on the account after approval.
export const assertNotRequester = (account, userId) => {
  if (sameId(account.requestedBy, userId)) throw httpError(403, MAKER_CHECKER_MESSAGE);
};

export const assertCanReview = (account, userId) => {
  if (account.approvalStatus !== "pending_approval" || !account.pendingChange) {
    throw httpError(409, "There is no change waiting for approval on this account.");
  }
  assertNotRequester(account, userId);
};

const isClosed = (account) => account.status === "closed";

// Manual penny-drop result (pure checks, tested).
export const assertCanVerify = (account, userId) => {
  if (isClosed(account)) throw httpError(409, "This account is closed.");
  if (!account.approvedAt) throw httpError(409, "Approve the account before verifying it.");
  assertNotRequester(account, userId);
};

export const assertCanEdit = (account) => {
  if (isClosed(account)) throw httpError(409, "Closed accounts can't be edited. Add the account again if it is reopened.");
};

// Closing (pure checks, tested). There is at most one primary account
// (unique index), so a primary account is always the only one.
export const PENDING_CHANGE_MESSAGE = "A change is already waiting for approval.";

// Pending requests are never replaced: approve, reject or withdraw first.
export const assertNoPendingChange = (account) => {
  if (account.approvalStatus === "pending_approval") throw httpError(409, PENDING_CHANGE_MESSAGE);
};

export const WITHDRAW_OTHERS_MESSAGE = "Only the person who submitted this request can withdraw it.";

export const assertCanWithdraw = (account, userId) => {
  if (account.approvalStatus !== "pending_approval" || !account.pendingChange) {
    throw httpError(409, "There is no request waiting for approval on this account.");
  }
  if (!sameId(account.requestedBy, userId)) throw httpError(403, WITHDRAW_OTHERS_MESSAGE);
};

export const assertCanRequestClose = (account) => {
  if (isClosed(account)) throw httpError(409, "This account is already closed.");
  if (!account.approvedAt) {
    throw httpError(409, "Only approved accounts can be closed. An approver can reject a new account that isn't needed.");
  }
  assertNoPendingChange(account);
  if (account.isPrimary) {
    throw httpError(409, "This is the primary account. Make another account primary before closing this one.");
  }
};

// --------------------------------------------------
// Validation
// --------------------------------------------------

const SERIAL = /^[A-Za-z0-9][A-Za-z0-9 /_.-]{0,29}$/;
const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Returns the requested detail values (encrypted number included) or throws.
// lookupIfsc: only for a sub-member bank, whose IFSCs use the sponsor
// bank's code (see utils/indianBanks.js).
export const validateRequest = async (company, body, { existing, lookupIfsc = defaultLookupIfsc } = {}) => {
  const errors = {};
  const details = {};

  details.serialNo = text(body.serialNo);
  if (!details.serialNo) errors.serialNo = "Enter the account serial no.";
  else if (!SERIAL.test(details.serialNo)) errors.serialNo = "Use up to 30 letters, digits, spaces or / - _ .";

  const gst = body.gstRegistration || null;
  if (!gst) errors.gstRegistration = "Select the GSTIN this account belongs to.";
  else if (!isId(gst) || !(await CompanyRegistration.exists({ _id: gst, company: company._id, type: "gstin" }))) {
    errors.gstRegistration = "That GSTIN isn't one of this company's registrations.";
  } else details.gstRegistration = new mongoose.Types.ObjectId(String(gst));

  details.holderName = text(body.holderName);
  if (!details.holderName) errors.holderName = "Enter the account holder name.";
  else if (details.holderName.length > 120) errors.holderName = "Must not exceed 120 characters.";
  else if (checkAs("orgName", details.holderName, "Account holder name")) errors.holderName = checkAs("orgName", details.holderName, "Account holder name");

  const number = String(body.accountNumber ?? "").replace(/\s+/g, "");
  const confirm = String(body.confirmAccountNumber ?? "").replace(/\s+/g, "");
  if (number || !existing) {
    if (!number) errors.accountNumber = "Enter the account number.";
    else if (!/^\d{9,18}$/.test(number)) errors.accountNumber = "Account number must be 9 to 18 digits.";
    else if (number !== confirm) errors.confirmAccountNumber = "The account numbers don't match.";
    else {
      details.accountNumberEncrypted = encryptSecret(number);
      details.accountNumberLast4 = number.slice(-4);
      details.accountNumberHash = hashSecret(number);
    }
  }

  const bank = findBank(body.bankName);
  if (!text(body.bankName)) errors.bankName = "Choose the bank.";
  else if (!bank) errors.bankName = "Choose the bank from the list.";
  else details.bankName = bank.name;

  const ifsc = validateIfsc(body.ifsc);
  if (!ifsc.ok) errors.ifsc = ifsc.error;
  else if (!ifsc.value) errors.ifsc = "Enter the IFSC.";
  else details.ifsc = ifsc.value;

  // The IFSC's first 4 letters are the bank's code.
  if (bank && details.ifsc) {
    let match = ifscBankMatch(details.ifsc, bank.name);
    if (match === "unknown") {
      try {
        match = ifscBankMatch(details.ifsc, bank.name, (await lookupIfsc(details.ifsc)).bankCode);
      } catch {
        match = "unconfirmed";
      }
    }
    if (match === "mismatch") errors.ifsc = ifscBankMessage(details.ifsc, bank.name);
    // Lookup down: don't block the save; the account carries an amber
    // "IFSC not confirmed" flag until it is saved with the lookup working.
    details.ifscUnconfirmed = match === "unconfirmed";
  }

  // The branch's full address (filled from the IFSC lookup, editable).
  details.branch = text(body.branch);
  if (details.branch.length > 300) errors.branch = "Must not exceed 300 characters.";
  else if (checkAs("longAddress", details.branch, "Branch address")) errors.branch = checkAs("longAddress", details.branch, "Branch address");

  details.accountType = body.accountType || "current";
  if (!ACCOUNT_TYPES.includes(details.accountType)) errors.accountType = "Select the account type.";

  const purposes = Array.isArray(body.purposes) ? [...new Set(body.purposes.map(String))] : [];
  const allowed = allowedPurposeKeys(company, existing?.purposes || []);
  if (purposes.some((purpose) => !allowed.has(purpose))) errors.purposes = "Select purposes from the company's list (09 Settings).";
  details.purposes = purposes;

  details.isPrimary = body.isPrimary === true;

  const proof = body.proofDocument || null;
  if (!proof) errors.proofDocument = "Upload a cancelled cheque or bank letter.";
  else if (!isId(proof) || !(await CompanyDocument.exists({ _id: proof, company: company._id }))) {
    errors.proofDocument = "The proof document was not found. Upload it again.";
  } else details.proofDocument = new mongoose.Types.ObjectId(String(proof));

  if (Object.keys(errors).length) throw fieldErrors(errors);

  // Serial numbers are unique per company (any case), live or requested.
  const serial = new RegExp(`^${escapeRegex(details.serialNo)}$`, "i");
  const serialTaken = await CompanyBankAccount.exists({
    company: company._id,
    _id: { $ne: existing?._id },
    $or: [{ serialNo: serial }, { "pendingChange.serialNo": serial }],
  });
  if (serialTaken) throw fieldErrors({ serialNo: "Another account of this company has this serial no." });

  if (details.accountNumberHash) {
    const duplicate = await CompanyBankAccount.findOne({
      company: company._id,
      _id: { $ne: existing?._id },
      $or: [{ accountNumberHash: details.accountNumberHash }, { "pendingChange.accountNumberHash": details.accountNumberHash }],
    }).lean();
    if (duplicate) {
      throw fieldErrors({
        accountNumber:
          duplicate.status === "closed"
            ? "This account number belongs to a closed account of this company."
            : "This account number is already listed for the company.",
      });
    }
  }

  return details;
};

// --------------------------------------------------
// Submit (create / edit)
// --------------------------------------------------

export const createBankAccount = async (companyId, body, userId) => {
  const company = await findCompanyOr404(companyId);
  const details = await validateRequest(company, body);
  const now = new Date();

  let account;
  try {
    account = await CompanyBankAccount.create({
      company: company._id,
      // A new account shows its requested details, but cannot be primary
      // (or used) until approved.
      ...details,
      isPrimary: false,
      pendingChange: details,
      approvalStatus: "pending_approval",
      verificationStatus: "pending",
      requestedBy: userId,
      requestedAt: now,
      createdBy: userId,
      updatedBy: userId,
    });
  } catch (error) {
    if (error.code === 11000) throw fieldErrors({ accountNumber: "This account number is already listed for the company." });
    throw error;
  }

  await writeAudit(
    company._id,
    userId,
    Object.entries(AUDIT_FIELDS).map(([field, get]) => ({
      entity: "bank_account",
      entityId: account._id,
      entityLabel: accountLabel(details),
      action: "submit",
      field,
      oldValue: "",
      newValue: String(get(details) ?? "").slice(0, 300),
    }))
  );

  return getPublicAccount(company._id, account._id);
};

const changedDetails = (account, details) => {
  const changes = {};
  for (const field of DETAIL_FIELDS) {
    // The flag alone isn't a change (it goes with one, below).
    if (details[field] === undefined || field === "ifscUnconfirmed") continue;
    const before = account[field];
    const after = details[field];
    const same =
      field === "accountNumberEncrypted"
        ? false // compared through the hash below
        : JSON.stringify(before?.toString ? before.toString() : before) === JSON.stringify(after?.toString ? after.toString() : after);
    if (!same) changes[field] = after;
  }
  // A re-entered identical number is not a change.
  if (details.accountNumberHash && details.accountNumberHash === account.accountNumberHash) {
    delete changes.accountNumberEncrypted;
    delete changes.accountNumberLast4;
    delete changes.accountNumberHash;
  }
  if (Array.isArray(account.purposes) && JSON.stringify([...account.purposes].sort()) === JSON.stringify([...(details.purposes || [])].sort())) {
    delete changes.purposes;
  }
  if (Object.keys(changes).length && details.ifscUnconfirmed !== undefined) changes.ifscUnconfirmed = details.ifscUnconfirmed;
  return changes;
};

export const updateBankAccount = async (companyId, accountId, body, userId) => {
  const company = await findCompanyOr404(companyId);
  if (!isId(accountId)) throw httpError(400, "Invalid account ID.");
  const account = await CompanyBankAccount.findOne({ _id: accountId, company: company._id });
  if (!account) throw httpError(404, "Bank account not found.");
  assertCanEdit(account);
  assertNoPendingChange(account);

  const details = await validateRequest(company, body, { existing: account });
  const isNew = !account.approvedAt;
  const changes = changedDetails(account.toObject(), details);

  if (!isNew && Object.keys(changes).length === 0) {
    // Saved again with the IFSC lookup working: only the amber flag clears
    // (not a change of details, so no approval).
    if (account.ifscUnconfirmed && details.ifscUnconfirmed === false) {
      account.ifscUnconfirmed = false;
      account.updatedBy = userId;
      await account.save();
      await writeAudit(company._id, userId, [
        { entity: "bank_account", entityId: account._id, entityLabel: accountLabel(account.toObject()), action: "verify", field: "ifsc", oldValue: "not confirmed", newValue: "confirmed by the IFSC lookup" },
      ]);
      return getPublicAccount(company._id, account._id);
    }
    throw httpError(400, "Nothing has changed, so there is nothing to submit.");
  }

  const previousRequest = account.pendingChange?.toObject?.() || null;

  if (isNew) {
    // Never approved: the record itself is the request. Resubmitting a
    // rejected new account puts it back in the queue.
    Object.assign(account, { ...details, isPrimary: false });
    account.pendingChange = {
      ...Object.fromEntries(DETAIL_FIELDS.map((field) => [field, account.get(field)])),
      isPrimary: details.isPrimary,
    };
  } else {
    // Replaces any waiting request, including a close request.
    account.pendingChange = {
      ...changes,
      action: "update",
      previousRequestedBy: account.requestedBy || undefined,
      previousRequestedAt: account.requestedAt || undefined,
    };
  }

  Object.assign(account, {
    approvalStatus: "pending_approval",
    requestedBy: userId,
    requestedAt: new Date(),
    rejectedBy: null,
    rejectedAt: null,
    rejectionReason: "",
    updatedBy: userId,
  });

  try {
    await account.save();
  } catch (error) {
    if (error.code === 11000) throw fieldErrors({ accountNumber: "This account number is already listed for the company." });
    throw error;
  }

  const live = account.toObject();
  const requested = { ...live, ...(account.pendingChange?.toObject?.() || {}) };
  await writeAudit(
    company._id,
    userId,
    Object.entries(AUDIT_FIELDS)
      .map(([field, get]) => ({
        entity: "bank_account",
        entityId: account._id,
        entityLabel: accountLabel(live),
        action: "submit",
        field,
        oldValue: String((isNew ? get(previousRequest || {}) : get(live)) ?? ""),
        newValue: String(get(requested) ?? ""),
      }))
      .filter((entry) => entry.oldValue !== entry.newValue)
  );

  return getPublicAccount(company._id, account._id);
};

// --------------------------------------------------
// Review (approve / reject) and verification
// --------------------------------------------------

const loadForReview = async (companyId, accountId) => {
  const company = await findCompanyOr404(companyId);
  if (!isId(accountId)) throw httpError(400, "Invalid account ID.");
  const account = await CompanyBankAccount.findOne({ _id: accountId, company: company._id });
  if (!account) throw httpError(404, "Bank account not found.");
  return { company, account };
};

// --------------------------------------------------
// Close (maker-checker, never deletes)
// --------------------------------------------------

export const requestCloseBankAccount = async (companyId, accountId, userId, body = {}) => {
  const { company, account } = await loadForReview(companyId, accountId);
  assertCanRequestClose(account);

  const reason = text(body.reason).slice(0, 300);
  if (!reason) throw fieldErrors({ reason: "Say why the account is being closed." });

  Object.assign(account, {
    pendingChange: {
      action: "close",
      closeReason: reason,
      previousRequestedBy: account.requestedBy || undefined,
      previousRequestedAt: account.requestedAt || undefined,
    },
    approvalStatus: "pending_approval",
    requestedBy: userId,
    requestedAt: new Date(),
    rejectedBy: null,
    rejectedAt: null,
    rejectionReason: "",
    updatedBy: userId,
  });
  await account.save();

  await writeAudit(company._id, userId, [
    { entity: "bank_account", entityId: account._id, entityLabel: accountLabel(account), action: "submit", field: "status", oldValue: "active", newValue: "closed" },
    { entity: "bank_account", entityId: account._id, entityLabel: accountLabel(account), action: "submit", field: "closeReason", oldValue: "", newValue: reason },
  ]);

  return getPublicAccount(company._id, account._id);
};

const approveClose = async (company, account, userId) => {
  // Re-check: the account may have become primary since the request.
  if (account.isPrimary) {
    throw httpError(409, "This is the primary account. Make another account primary before closing this one.");
  }

  const reason = account.pendingChange.closeReason || "";
  Object.assign(account, {
    status: "closed",
    closeReason: reason,
    closeRequestedBy: account.requestedBy,
    closedBy: userId,
    closedAt: new Date(),
    approvalStatus: "approved",
    pendingChange: null,
    updatedBy: userId,
  });
  await account.save();

  await writeAudit(company._id, userId, [
    { entity: "bank_account", entityId: account._id, entityLabel: accountLabel(account), action: "approve", field: "status", oldValue: "active", newValue: "closed" },
  ]);

  return getPublicAccount(company._id, account._id);
};

export const approveBankAccount = async (companyId, accountId, userId) => {
  const { company, account } = await loadForReview(companyId, accountId);
  assertCanReview(account, userId);

  if (account.pendingChange.action === "close") return approveClose(company, account, userId);

  const request = account.pendingChange.toObject();
  const before = account.toObject();
  const numberChanged = Boolean(request.accountNumberHash) && request.accountNumberHash !== before.accountNumberHash;
  const needsVerification = !account.approvedAt || numberChanged || (request.ifsc && request.ifsc !== before.ifsc);

  for (const field of DETAIL_FIELDS) {
    if (request[field] !== undefined && request[field] !== null && field !== "isPrimary") account.set(field, request[field]);
  }

  if (request.isPrimary === true && isClosed(account)) {
    throw httpError(409, "A closed account can't be made primary.");
  }

  if (request.isPrimary === true) {
    // Partial unique index allows one primary: clear the others first.
    await CompanyBankAccount.updateMany(
      { company: company._id, _id: { $ne: account._id }, isPrimary: true },
      { $set: { isPrimary: false, updatedBy: userId } }
    );
    account.isPrimary = true;
  } else if (request.isPrimary === false) {
    account.isPrimary = false;
  }

  Object.assign(account, {
    approvalStatus: "approved",
    pendingChange: null,
    approvedBy: userId,
    approvedAt: new Date(),
    updatedBy: userId,
  });

  if (needsVerification) {
    Object.assign(account, {
      verificationStatus: "pending",
      verificationMethod: "",
      verificationNote: "",
      verifiedBy: null,
      verifiedAt: null,
    });
  }

  await account.save();

  // Penny drop, if a provider is configured. A failure here never undoes
  // the approval; the account just stays "pending verification".
  if (needsVerification) {
    try {
      const result = await verifyBankAccount({
        ifsc: account.ifsc,
        accountNumber: decryptSecret(account.accountNumberEncrypted),
        holderName: account.holderName,
      });
      if (result?.status === "verified" || result?.status === "rejected") {
        Object.assign(account, {
          verificationStatus: result.status,
          verificationMethod: "penny_drop",
          verificationNote: String(result.note || "").slice(0, 200),
          verifiedAt: new Date(),
        });
        await account.save();
      }
    } catch (error) {
      logger.error("Penny drop failed", { error: error });
    }
  }

  const after = account.toObject();
  await writeAudit(company._id, userId, [
    {
      entity: "bank_account",
      entityId: account._id,
      entityLabel: accountLabel(after),
      action: "approve",
      field: "approvalStatus",
      oldValue: "pending_approval",
      newValue: "approved",
    },
    ...Object.entries(AUDIT_FIELDS)
      .map(([field, get]) => ({
        entity: "bank_account",
        entityId: account._id,
        entityLabel: accountLabel(after),
        action: "approve",
        field,
        oldValue: before.approvedAt ? String(get(before) ?? "") : "",
        newValue: String(get(after) ?? ""),
      }))
      .filter((entry) => entry.oldValue !== entry.newValue),
  ]);

  return getPublicAccount(company._id, account._id);
};

// The requester takes their own request back. Approved accounts return to
// their live details; a never-approved account becomes "withdrawn" and can be
// edited and resubmitted (nothing is deleted).
export const withdrawBankRequest = async (companyId, accountId, userId) => {
  const { company, account } = await loadForReview(companyId, accountId);
  assertCanWithdraw(account, userId);

  const request = account.pendingChange.toObject();
  const kind = request.action === "close" ? "close request" : account.approvedAt ? "change" : "new account";

  if (account.approvedAt) {
    Object.assign(account, {
      approvalStatus: "approved",
      pendingChange: null,
      requestedBy: request.previousRequestedBy || null,
      requestedAt: request.previousRequestedAt || null,
      updatedBy: userId,
    });
  } else {
    Object.assign(account, { approvalStatus: "withdrawn", updatedBy: userId });
  }
  await account.save();

  await writeAudit(company._id, userId, [
    {
      entity: "bank_account",
      entityId: account._id,
      entityLabel: accountLabel(account),
      action: "withdraw",
      field: "approvalStatus",
      oldValue: "pending_approval",
      newValue: `${kind} withdrawn`,
    },
  ]);

  return getPublicAccount(company._id, account._id);
};

export const rejectBankAccount = async (companyId, accountId, userId, reason) => {
  const { company, account } = await loadForReview(companyId, accountId);
  assertCanReview(account, userId);

  const note = text(reason).slice(0, 300);
  const wasApproved = Boolean(account.approvedAt);
  // Rejecting a close request leaves the account active.
  const wasRequestToClose = account.pendingChange?.action === "close";

  Object.assign(account, {
    // An approved account keeps its live details; a new one is rejected.
    approvalStatus: wasApproved ? "approved" : "rejected",
    pendingChange: wasApproved ? null : account.pendingChange,
    rejectedBy: userId,
    rejectedAt: new Date(),
    rejectionReason: note,
    updatedBy: userId,
  });
  await account.save();

  await writeAudit(company._id, userId, [
    {
      entity: "bank_account",
      entityId: account._id,
      entityLabel: accountLabel(account),
      action: "reject",
      field: "approvalStatus",
      oldValue: "pending_approval",
      newValue: wasRequestToClose ? "close request rejected" : wasApproved ? "change rejected" : "rejected",
    },
    ...(note
      ? [{ entity: "bank_account", entityId: account._id, entityLabel: accountLabel(account), action: "reject", field: "reason", oldValue: "", newValue: note }]
      : []),
  ]);

  return getPublicAccount(company._id, account._id);
};

// Manual penny-drop result. Route requires organization.company.approve.
export const verifyBankAccountManually = async (companyId, accountId, userId, body = {}) => {
  const { company, account } = await loadForReview(companyId, accountId);

  assertCanVerify(account, userId);
  if (!["verified", "rejected"].includes(body.status)) throw httpError(400, "Choose verified or failed.");

  const before = account.verificationStatus;
  Object.assign(account, {
    verificationStatus: body.status,
    verificationMethod: "manual",
    verificationNote: text(body.note).slice(0, 200),
    verifiedBy: userId,
    verifiedAt: new Date(),
    updatedBy: userId,
  });
  await account.save();

  await writeAudit(company._id, userId, [
    {
      entity: "bank_account",
      entityId: account._id,
      entityLabel: accountLabel(account),
      action: "verify",
      field: "verificationStatus",
      oldValue: before,
      newValue: body.status,
    },
  ]);

  return getPublicAccount(company._id, account._id);
};
