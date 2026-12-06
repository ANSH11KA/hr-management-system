import mongoose from "mongoose";

import {
  ACCOUNT_TYPES,
  APPROVAL_STATUSES,
  BANK_VERIFICATION_STATUSES,
} from "../utils/companyProfileConstants.js";

// Company bank accounts (spec §4/04) with maker-checker.
//
// The live fields are what payroll may use once the account is approved
// and verified. Every create or edit is a *request* stored in
// `pendingChange`; nothing in it takes effect until a second person with
// organization.company.approve approves it (companyBankService).
// A new account's live fields hold the requested values from the start,
// so the request can be shown, but isPrimary only turns on at approval.
//
// The account number is encrypted at rest and never returned to clients;
// only the last four digits are.

// purposes: keys from the company's list (utils/bankPurposes.js).
const accountDetailsFields = {
  serialNo: { type: String, trim: true },
  gstRegistration: { type: mongoose.Schema.Types.ObjectId, ref: "CompanyRegistration" },
  holderName: { type: String, trim: true },
  accountNumberEncrypted: { type: String },
  accountNumberLast4: { type: String },
  accountNumberHash: { type: String },
  ifsc: { type: String, trim: true, uppercase: true },
  ifscUnconfirmed: { type: Boolean },
  bankName: { type: String, trim: true },
  branch: { type: String, trim: true },
  accountType: { type: String, enum: ACCOUNT_TYPES },
  purposes: { type: [String], default: undefined },
  isPrimary: { type: Boolean },
  proofDocument: { type: mongoose.Schema.Types.ObjectId, ref: "CompanyDocument" },
};

const pendingChangeSchema = new mongoose.Schema(
  {
    ...accountDetailsFields,
    // "update" (or missing, for older requests): apply the detail fields.
    // "close": mark the account closed; no detail fields.
    action: { type: String, enum: ["update", "close"] },
    closeReason: { type: String, trim: true },
    // Who submitted the change in effect before this request; restored if
    // the request is withdrawn (verification maker-checker uses requestedBy).
    previousRequestedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    previousRequestedAt: { type: Date },
  },
  { _id: false }
);

const companyBankAccountSchema = new mongoose.Schema(
  {
    company: { type: mongoose.Schema.Types.ObjectId, ref: "Company", required: true, index: true },

    // The company's own internal number for the account, unique per
    // company. Required on every save; accounts created before it existed
    // have none until edited.
    serialNo: { type: String, trim: true, default: "" },
    // The GST registration (a gstin CompanyRegistration) the account is
    // tied to. Required on every save, like serialNo.
    gstRegistration: { type: mongoose.Schema.Types.ObjectId, ref: "CompanyRegistration", default: null },

    holderName: { type: String, trim: true, required: true },
    accountNumberEncrypted: { type: String, required: true },
    accountNumberLast4: { type: String, required: true },
    // HMAC of the number, to reject duplicates without decrypting.
    accountNumberHash: { type: String, required: true },
    ifsc: { type: String, trim: true, uppercase: true, required: true },
    // The IFSC lookup was down at save time, so the IFSC couldn't be
    // matched to the bank: saved anyway and shown with an amber flag.
    ifscUnconfirmed: { type: Boolean, default: false },
    bankName: { type: String, trim: true, default: "" },
    // The branch's full address (filled from the IFSC lookup, editable).
    branch: { type: String, trim: true, default: "" },
    accountType: { type: String, enum: ACCOUNT_TYPES, default: "current" },
    purposes: { type: [String], default: [] },
    isPrimary: { type: Boolean, default: false },
    proofDocument: { type: mongoose.Schema.Types.ObjectId, ref: "CompanyDocument", default: null },

    // Penny drop (or manual) verification of the live account details.
    verificationStatus: { type: String, enum: BANK_VERIFICATION_STATUSES, default: "pending" },
    verificationMethod: { type: String, enum: ["manual", "penny_drop", ""], default: "" },
    verificationNote: { type: String, trim: true, default: "" },
    verifiedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    verifiedAt: { type: Date, default: null },

    // Maker-checker.
    approvalStatus: { type: String, enum: APPROVAL_STATUSES, default: "pending_approval" },
    pendingChange: { type: pendingChangeSchema, default: null },
    requestedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    requestedAt: { type: Date, default: null },
    approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    approvedAt: { type: Date, default: null },
    rejectedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    rejectedAt: { type: Date, default: null },
    rejectionReason: { type: String, trim: true, default: "" },

    // Closing never deletes the record (payroll history may point to it).
    // A closed account can't be edited, verified or made primary.
    status: { type: String, enum: ["active", "closed"], default: "active" },
    closeReason: { type: String, trim: true, default: "" },
    closeRequestedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    closedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    closedAt: { type: Date, default: null },

    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  },
  { timestamps: true }
);

// One primary account per company, enforced by MongoDB.
companyBankAccountSchema.index(
  { company: 1 },
  { unique: true, partialFilterExpression: { isPrimary: true }, name: "unique_primary_bank_account" }
);

// The same account number cannot be added twice to a company.
companyBankAccountSchema.index(
  { company: 1, accountNumberHash: 1 },
  { unique: true, name: "unique_company_bank_account_number" }
);

const CompanyBankAccount =
  mongoose.models.CompanyBankAccount || mongoose.model("CompanyBankAccount", companyBankAccountSchema);

export default CompanyBankAccount;
