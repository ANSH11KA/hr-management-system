import mongoose from "mongoose";

import {
  DOCUMENT_CATEGORIES,
  DOCUMENT_STATUSES,
} from "../utils/companyProfileConstants.js";

// The only Company Profile collection that stores file references (spec §4/08).
// Other records (registration proof, TAN and registration certificates, ...)
// point here by id.
const companyDocumentSchema = new mongoose.Schema(
  {
    company: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Company",
      required: true,
      index: true,
    },

    category: {
      type: String,
      enum: DOCUMENT_CATEGORIES,
      required: true,
    },

    // Document number (CIN, TAN, GSTIN, ...) where it has one.
    number: { type: String, trim: true, default: "" },

    // YYYY-MM-DD.
    issuedOn: { type: String, default: "" },
    expiresOn: { type: String, default: "" },

    status: {
      type: String,
      enum: DOCUMENT_STATUSES,
      default: "pending",
    },
    reviewNote: { type: String, trim: true, default: "" },
    reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    reviewedAt: { type: Date, default: null },

    // "library": uploaded in 08 Documents and kept for its own sake.
    // "section" (or missing, for step 3 uploads): uploaded as an attachment
    // of another section; "Not linked" once nothing references it.
    source: { type: String, enum: ["library", "section"], default: "section" },

    file: {
      storedName: { type: String, required: true },
      originalName: { type: String, required: true, trim: true },
      mimeType: { type: String, required: true },
      size: { type: Number, required: true },
    },

    uploadedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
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

companyDocumentSchema.index({ company: 1, category: 1, createdAt: -1 });
companyDocumentSchema.index({ expiresOn: 1 }, { name: "company_document_expiry" });

const CompanyDocument =
  mongoose.models.CompanyDocument ||
  mongoose.model("CompanyDocument", companyDocumentSchema);

export default CompanyDocument;
