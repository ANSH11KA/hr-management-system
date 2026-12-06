import mongoose from "mongoose";

import { DSC_CUSTODY_ACTIONS, DSC_CUSTODY_STATUSES, DSC_TYPES } from "../utils/companyProfileConstants.js";

// A digital signature certificate (USB token) of a signatory (spec §4/06).
// A signatory holds one or more. Private keys stay on the token: nothing
// here can hold one.
//
// Secrets (token password, e-KYC PIN, download key) are encrypted with
// DSC_SECRET_KEY (shared/utils/dscSecret.js) and never listed: only
// has<Name> flags go out; reading one needs dsc.secret.read, the user's
// password again, and is audited (companyDscService.revealDscSecret).
//
// Custody: the token sits in the company's DSC box at slotNo until HR
// issues it to an employee, who must accept it; the employee returns it
// and HR accepts the return. custodyLog is append-only (written only by
// companyDscService).

const custodyEntrySchema = new mongoose.Schema(
  {
    action: { type: String, enum: DSC_CUSTODY_ACTIONS, required: true },
    at: { type: Date, required: true },
    by: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    // The employee the token went to or came back from.
    employee: { type: mongoose.Schema.Types.ObjectId, ref: "Employee", default: null },
    slotNo: { type: String, default: "" },
    // "box" or an employee's name at the time, for reading the log later.
    from: { type: String, default: "" },
    to: { type: String, default: "" },
    // Who accepted (employee's user for an issue, HR for a return).
    acceptedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    note: { type: String, default: "" },
  },
  { _id: false }
);

const companyDscSchema = new mongoose.Schema(
  {
    company: { type: mongoose.Schema.Types.ObjectId, ref: "Company", required: true, index: true },
    signatory: { type: mongoose.Schema.Types.ObjectId, ref: "CompanySignatory", required: true, index: true },

    type: { type: String, enum: [...DSC_TYPES, ""], default: "" },
    certificateNo: { type: String, trim: true, default: "" },
    // YYYY-MM-DD.
    issuedOn: { type: String, default: "" },
    validTill: { type: String, default: "" },
    // Where the token is kept in the company's DSC box. Unique per company.
    slotNo: { type: String, trim: true, required: true },
    // Built-in keys (DSC_PORTALS) or the company's own (custom_<slug>).
    portals: { type: [String], default: [] },

    tokenPasswordEncrypted: { type: String, default: "" },
    ekycPinEncrypted: { type: String, default: "" },
    downloadKeyEncrypted: { type: String, default: "" },
    // Set when HR cleared the download key after downloading the DSC.
    downloadKeyClearedAt: { type: Date, default: null },
    downloadKeyClearedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },

    custody: {
      status: { type: String, enum: DSC_CUSTODY_STATUSES, default: "in_box" },
      // with_employee / return_pending: who has it.
      holder: { type: mongoose.Schema.Types.ObjectId, ref: "Employee", default: null },
      // issue_pending: who it was issued to.
      pendingTo: { type: mongoose.Schema.Types.ObjectId, ref: "Employee", default: null },
      since: { type: Date, default: null },
    },
    custodyLog: { type: [custodyEntrySchema], default: [] },

    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  },
  { timestamps: true }
);

companyDscSchema.index({ company: 1, slotNo: 1 }, { unique: true, name: "unique_dsc_slot_per_company" });
companyDscSchema.index({ validTill: 1 }, { name: "dsc_expiry" });
companyDscSchema.index({ "custody.holder": 1 }, { name: "dsc_holder" });
companyDscSchema.index({ "custody.pendingTo": 1 }, { name: "dsc_pending_to" });

const CompanyDsc = mongoose.models.CompanyDsc || mongoose.model("CompanyDsc", companyDscSchema);

export default CompanyDsc;
