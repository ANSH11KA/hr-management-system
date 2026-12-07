
import mongoose from "mongoose";
import { LEGACY_POLICY_CATEGORIES, LEGACY_POLICY_STATUSES, POLICY_CATEGORIES, POLICY_STATUSES } from "../services/policyRules.js";

const attachmentFields = {
  fileName: { type: String, default: null },
  filePath: { type: String, default: null },
  mimeType: { type: String, default: null },
  fileSize: { type: Number, default: null },
};

// One published version as employees saw it (what they acknowledge).
const versionSchema = new mongoose.Schema(
  {
    version: { type: Number, required: true, min: 1 },
    title: { type: String, default: "" },
    content: { type: String, default: "" },
    attachment: attachmentFields,
    effectiveDate: { type: Date, default: null },
    publishedAt: { type: Date, required: true },
    publishedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    changeNote: { type: String, trim: true, maxlength: 1000, default: "" },
  },
  { _id: false }
);

// Every status change and edit: who, when, what.
const historySchema = new mongoose.Schema(
  {
    action: { type: String, required: true },
    fromStatus: { type: String, default: null },
    toStatus: { type: String, default: null },
    version: { type: Number, default: null },
    by: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    at: { type: Date, default: Date.now },
    note: { type: String, trim: true, maxlength: 1000, default: "" },
  },
  { _id: false }
);

const policySchema = new mongoose.Schema(
  {
    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 180,
    },

    description: {
      type: String,
      trim: true,
      maxlength: 500,
      default: "",
    },

    // Policy content written by HR (the draft, or the current version).
    content: {
      type: String,
      trim: true,
      default: "",
    },

    // New and edited policies use POLICY_CATEGORIES; older ones may keep a
    // legacy category (policyRules.js).
    category: {
      type: String,
      enum: [...POLICY_CATEGORIES, ...LEGACY_POLICY_CATEGORIES],
      default: "Other",
      required: true,
      index: true,
    },

    // Of the current version.
    effectiveDate: {
      type: Date,
      default: null,
    },

    // Draft -> Published -> Archived. "Inactive" (older records) shows as
    // Archived.
    status: {
      type: String,
      enum: [...POLICY_STATUSES, ...LEGACY_POLICY_STATUSES],
      default: "Draft",
      required: true,
      index: true,
    },

    // Optional PDF attachment (of the draft, or the current version).
    attachment: attachmentFields,

    // The published version (0 = never published). Older published policies
    // have none stored and count as version 1 (policyRules.currentVersionOf).
    version: { type: Number, default: 0, min: 0 },
    versions: { type: [versionSchema], default: [] },

    // Who it is for. Empty lists mean everyone; each non-empty list must
    // match (company AND department AND location).
    audience: {
      companies: [{ type: mongoose.Schema.Types.ObjectId, ref: "Company" }],
      departments: [{ type: String, trim: true }],
      locations: [{ type: mongoose.Schema.Types.ObjectId, ref: "Location" }],
    },

    history: { type: [historySchema], default: [] },

    publishedAt: {
      type: Date,
      default: null,
    },

    archivedAt: { type: Date, default: null },

    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    updatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

// Require either written content or a PDF attachment.
policySchema.pre("validate", function () {
  const hasContent = Boolean(this.content?.trim());
  const hasAttachment = Boolean(this.attachment?.filePath);

  if (!hasContent && !hasAttachment) {
    this.invalidate(
      "content",
      "A policy must contain written content or a PDF attachment."
    );
  }
});

policySchema.index({ status: 1, category: 1, publishedAt: -1 });

export default mongoose.models.Policy || mongoose.model("Policy", policySchema);
