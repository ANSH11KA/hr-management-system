import mongoose from "mongoose";

import { PORTAL_STATUSES, PORTAL_TYPES } from "../utils/companyProfileConstants.js";

// Government portal logins (spec §4/05).
// There is deliberately NO password, OTP or secret field. The schema is
// strict "throw", so even a code path that tried to write one would fail.
const companyPortalSchema = new mongoose.Schema(
  {
    company: { type: mongoose.Schema.Types.ObjectId, ref: "Company", required: true, index: true },
    portal: { type: String, enum: PORTAL_TYPES, required: true },
    // Display name for "other", or the state for Professional Tax.
    label: { type: String, trim: true, default: "" },
    url: { type: String, trim: true, default: "" },
    loginId: { type: String, trim: true, default: "" },
    registeredEmail: { type: String, trim: true, lowercase: true, default: "" },
    registeredMobile: { type: String, trim: true, default: "" },
    // YYYY-MM-DD.
    lastVerifiedOn: { type: String, default: "" },
    status: { type: String, enum: PORTAL_STATUSES, default: "active" },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  },
  { timestamps: true, strict: "throw" }
);

const CompanyPortal = mongoose.models.CompanyPortal || mongoose.model("CompanyPortal", companyPortalSchema);

export default CompanyPortal;
