import mongoose from "mongoose";

import { ADDRESS_TYPES } from "../utils/companyProfileConstants.js";

// Company addresses (spec §4/02). Replaces the embedded Company.address.
const companyAddressSchema = new mongoose.Schema(
  {
    company: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Company",
      required: true,
      index: true,
    },

    type: {
      type: String,
      enum: ADDRESS_TYPES,
      required: true,
    },

    // line1 and pin are required when the Legal section is saved
    // (companyAddressService). They are optional here so an incomplete old
    // embedded address can still be migrated, and then flagged for review.
    line1: { type: String, trim: true, default: "" },
    line2: { type: String, trim: true, default: "" },
    country: { type: String, trim: true, default: "India" },
    state: { type: String, trim: true, default: "" },
    district: { type: String, trim: true, default: "" },
    // Post office / locality, usually picked from the PIN directory.
    locality: { type: String, trim: true, default: "" },
    city: { type: String, trim: true, default: "" },
    pin: { type: String, trim: true, default: "" },

    // The GST registration (a gstin CompanyRegistration) for this place of
    // business, optional. The form suggests the GSTIN of the same state.
    gstRegistration: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "CompanyRegistration",
      default: null,
    },

    // Corporate office only: keep in sync with the registered address.
    sameAsRegistered: { type: Boolean, default: false },

    // Set when created from the old embedded Company.address.
    migratedFromEmbedded: { type: Boolean, default: false },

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

// At most one registered address per company, enforced by MongoDB.
// "Exactly one" is enforced when the Legal section is saved.
companyAddressSchema.index(
  { company: 1 },
  {
    unique: true,
    partialFilterExpression: { type: "registered" },
    name: "unique_registered_address",
  }
);

// Locality suggestions for a PIN (GET /organization/pincode/:pin/localities).
companyAddressSchema.index({ pin: 1, locality: 1 }, { name: "pin_locality" });

const CompanyAddress =
  mongoose.models.CompanyAddress ||
  mongoose.model("CompanyAddress", companyAddressSchema);

export default CompanyAddress;
