import mongoose from "mongoose";

import {
  GST_TYPES,
  REGISTRATION_STATUSES,
  REGISTRATION_TYPES,
} from "../utils/companyProfileConstants.js";

// Statutory registrations (spec §4/03): GSTIN, PF, ESIC, PT, S&E, LWF, ...
const companyRegistrationSchema = new mongoose.Schema(
  {
    company: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Company",
      required: true,
      index: true,
    },

    type: {
      type: String,
      enum: REGISTRATION_TYPES,
      required: true,
    },

    number: { type: String, trim: true, uppercase: true, required: true },

    // State name. For a GSTIN it is derived from the first two digits.
    state: { type: String, trim: true, default: "" },

    location: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Location",
      default: null,
    },

    // GSTIN only.
    gstType: {
      type: String,
      enum: GST_TYPES,
      default: undefined,
    },

    // YYYY-MM-DD.
    validFrom: { type: String, default: "" },
    validTill: { type: String, default: "" },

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

companyRegistrationSchema.index(
  { company: 1, type: 1, number: 1 },
  { unique: true, name: "unique_company_registration" }
);

const CompanyRegistration =
  mongoose.models.CompanyRegistration ||
  mongoose.model("CompanyRegistration", companyRegistrationSchema);

export default CompanyRegistration;
