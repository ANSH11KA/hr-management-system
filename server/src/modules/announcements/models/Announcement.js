import mongoose from "mongoose";
import {
  ANNOUNCEMENT_PRIORITIES,
  ANNOUNCEMENT_STATUSES,
  ANNOUNCEMENT_TYPES,
  LEGACY_ANNOUNCEMENT_STATUSES,
} from "../services/announcementRules.js";

// Every status change and edit: who, when, what.
const historySchema = new mongoose.Schema(
  {
    action: { type: String, required: true },
    fromStatus: { type: String, default: null },
    toStatus: { type: String, default: null },
    by: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    at: { type: Date, default: Date.now },
    note: { type: String, trim: true, maxlength: 1000, default: "" },
  },
  { _id: false }
);

const announcementSchema = new mongoose.Schema(
  {
    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 150,
    },

    description: {
      type: String,
      required: true,
      trim: true,
    },

    // Company, HR, Department, Business unit or Location (announcementRules).
    // Older announcements have none and count as HR.
    type: { type: String, enum: ANNOUNCEMENT_TYPES, default: undefined },

    // Shown first and announced in the bell when it goes live.
    important: { type: Boolean, default: false },

    priority: {
      type: String,
      enum: ANNOUNCEMENT_PRIORITIES,
      default: "Normal",
      required: true,
    },

    // Draft -> Published -> Archived ("Inactive" on older ones = Archived).
    status: {
      type: String,
      enum: [...ANNOUNCEMENT_STATUSES, ...LEGACY_ANNOUNCEMENT_STATUSES],
      default: "Draft",
      required: true,
      index: true,
    },

    // Who it is for. Empty lists mean everyone; each non-empty list must
    // match (shared/utils/audience.js).
    audience: {
      companies: [{ type: mongoose.Schema.Types.ObjectId, ref: "Company" }],
      businessUnits: [{ type: mongoose.Schema.Types.ObjectId, ref: "BusinessUnit" }],
      departments: [{ type: String, trim: true }],
      locations: [{ type: mongoose.Schema.Types.ObjectId, ref: "Location" }],
    },

    // Live from publishAt (null = as soon as it is published) to expiresAt.
    publishAt: { type: Date, default: null },

    publishedAt: {
      type: Date,
      default: null,
    },

    expiresAt: {
      type: Date,
      default: null,
    },

    archivedAt: { type: Date, default: null },

    // When the bell notification for an important announcement went out.
    notifiedAt: { type: Date, default: null },

    history: { type: [historySchema], default: [] },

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
  { timestamps: true }
);

announcementSchema.index({ status: 1, publishedAt: -1 });
// Home dashboard calendar: scheduled announcements by publish date.
announcementSchema.index({ status: 1, publishAt: 1 });
announcementSchema.index({ status: 1, important: 1, notifiedAt: 1 });

export default mongoose.models.Announcement || mongoose.model("Announcement", announcementSchema);
