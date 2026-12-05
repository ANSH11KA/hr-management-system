import mongoose from "mongoose";

import { REGISTRATION_STATUSES } from "../utils/companyProfileConstants.js";

// TANs (spec §4/03). A company can hold one per deduction point.
const companyTanSchema = new mongoose.Schema(
  {
    company: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Company",
      required: true,
      index: true,
    },

    tan: { type: String, trim: true, uppercase: true, required: true },

    // Free-text deduction point, e.g. "Mumbai HO payroll".
    deductionPoint: { type: String, trim: true, default: "" },

    location: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Location",
      default: null,
    },

    status: {
      type: String,
      enum: REGISTRATION_STATUSES,
      default: "active",
    },

    // Certificate, stored in CompanyDocument.
    document: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "CompanyDocument",
      default: null,
    },

    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },

    updatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
  },
  { timestamps: true }
);

companyTanSchema.index({ company: 1, tan: 1 }, { unique: true, name: "unique_company_tan" });

const CompanyTan =
  mongoose.models.CompanyTan || mongoose.model("CompanyTan", companyTanSchema);

export default CompanyTan;
