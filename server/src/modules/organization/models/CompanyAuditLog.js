import mongoose from "mongoose";

import { AUDIT_ACTIONS, AUDIT_ENTITIES } from "../utils/companyProfileConstants.js";

// Company Profile audit trail (spec §6): one entry per changed field, plus
// entries for views (portal section), submissions and approvals.
// Written only by companyAuditService. Entries are never updated or
// deleted through the application (see the middleware below).
// Secret values are masked before they are written.
const companyAuditLogSchema = new mongoose.Schema(
  {
    company: { type: mongoose.Schema.Types.ObjectId, ref: "Company", required: true, immutable: true },
    entity: { type: String, enum: AUDIT_ENTITIES, required: true, immutable: true },
    entityId: { type: mongoose.Schema.Types.ObjectId, default: null, immutable: true },
    // Human label for the record, e.g. "HDFC •••• 4521" or "GSTIN 27AAP…".
    entityLabel: { type: String, default: "", immutable: true },
    action: { type: String, enum: AUDIT_ACTIONS, required: true, immutable: true },
    field: { type: String, default: "", immutable: true },
    oldValue: { type: String, default: "", immutable: true },
    newValue: { type: String, default: "", immutable: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null, immutable: true },
    at: { type: Date, default: Date.now, immutable: true },
  },
  { collection: "companyauditlogs", versionKey: false }
);

companyAuditLogSchema.index({ company: 1, _id: -1 }, { name: "company_audit_newest_first" });

const appendOnly = () => {
  throw Object.assign(new Error("Company audit entries are append-only."), { statusCode: 500 });
};

companyAuditLogSchema.pre("save", function () {
  if (!this.isNew) appendOnly();
});

companyAuditLogSchema.pre(
  [
    "updateOne",
    "updateMany",
    "findOneAndUpdate",
    "replaceOne",
    "findOneAndReplace",
    "deleteOne",
    "deleteMany",
    "findOneAndDelete",
  ],
  { document: false, query: true },
  appendOnly
);

const CompanyAuditLog =
  mongoose.models.CompanyAuditLog || mongoose.model("CompanyAuditLog", companyAuditLogSchema);

export default CompanyAuditLog;
