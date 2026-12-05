import mongoose from "mongoose";

import {
  ENTITY_TYPES,
  COMPANY_STATUSES,
} from "../utils/companyProfileConstants.js";

const companySchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
    },

    legalName: {
      type: String,
      trim: true,
      default: "",
    },

    code: {
      type: String,
      trim: true,
      uppercase: true,
      default: undefined,
      sparse: true,
      unique: true,
    },

    industry: {
      type: String,
      trim: true,
      default: "",
    },

    registrationNumber: {
      type: String,
      trim: true,
      default: "",
    },

    contactEmail: {
      type: String,
      trim: true,
      lowercase: true,
      default: "",
    },

    phone: {
      type: String,
      trim: true,
      default: "",
    },

    website: {
      type: String,
      trim: true,
      default: "",
    },

    logo: {
      type: String,
      default: "",
    },

    address: {
      addressLine1: { type: String, trim: true, default: "" },
      addressLine2: { type: String, trim: true, default: "" },
      city: { type: String, trim: true, default: "" },
      state: { type: String, trim: true, default: "" },
      postalCode: { type: String, trim: true, default: "" },
      country: { type: String, trim: true, default: "India" },
    },

    timezone: {
      type: String,
      trim: true,
      default: "Asia/Kolkata",
    },

    currency: {
      type: String,
      trim: true,
      uppercase: true,
      default: "INR",
    },

    // JavaScript weekday values: Sunday = 0, Monday = 1, ..., Saturday = 6.
    workingDays: {
      type: [
        {
          type: Number,
          min: 0,
          max: 6,
        },
      ],
      default: [1, 2, 3, 4, 5, 6],
    },

    isActive: {
      type: Boolean,
      default: true,
      index: true,
    },

    // Company Profile §4 / 01 Basic info.
    entityType: {
      type: String,
      enum: ENTITY_TYPES,
      default: undefined,
    },

    // Legal status. No schema default: records created before this field
    // existed derive it from isActive (see companyProfileStatus.js).
    companyStatus: {
      type: String,
      enum: COMPANY_STATUSES,
      default: undefined,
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

companySchema.index({ name: 1 });

const Company =
  mongoose.models.Company ||
  mongoose.model("Company", companySchema);

export default Company;
