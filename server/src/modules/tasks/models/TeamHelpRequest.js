
import mongoose from "mongoose";

// Team help requests (tasks/services/helpRequestRules.js):
//   requester asks a helper -> the helper accepts or declines ->
//   a reviewer approves where required -> the helper works (progress) ->
//   completed. The requester can cancel while it is open; the reviewer or
//   HR can revoke approved help.
// Older requests have no history, contributions or reviewRequired: they
// were all reviewed by the requester's manager.
export const HELP_STATUSES = Object.freeze([
  "Pending Helper",
  "Pending Manager",
  "Approved",
  "In Progress",
  "Completed",
  "Declined by Helper",
  "Rejected by Manager",
  "Cancelled",
  "Revoked",
]);

const historySchema = new mongoose.Schema(
  {
    action: {
      type: String,
      enum: ["created", "accepted", "declined", "approved", "rejected", "started", "progress", "completed", "cancelled", "revoked"],
      required: true,
    },
    fromStatus: { type: String, default: null },
    toStatus: { type: String, default: null },
    by: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    byEmployee: { type: mongoose.Schema.Types.ObjectId, ref: "Employee", default: null },
    // HR acted because no manager could review.
    viaFallback: { type: Boolean, default: false },
    note: { type: String, trim: true, maxlength: 500, default: "" },
    at: { type: Date, default: Date.now },
  },
  { _id: true }
);

// The helper's progress updates: their contribution history.
const contributionSchema = new mongoose.Schema(
  {
    by: { type: mongoose.Schema.Types.ObjectId, ref: "Employee", required: true },
    progress: { type: Number, min: 0, max: 100, required: true },
    hours: { type: Number, min: 0, max: 24, default: 0 },
    note: { type: String, trim: true, maxlength: 1000, default: "" },
    at: { type: Date, default: Date.now },
  },
  { _id: true }
);

const teamHelpRequestSchema = new mongoose.Schema(
  {
    task: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "TaskAssignment",
      required: true,
      index: true,
    },

    requestedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Employee",
      required: true,
      index: true,
    },

    helper: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Employee",
      required: true,
      index: true,
    },

    // The reviewer's user: the helper's manager. null = HR reviews (no
    // manager could), or no review is needed (reviewRequired false).
    manager: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
      index: true,
    },

    reviewerEmployee: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Employee",
      default: null,
    },

    // Whether a reviewer must approve once the helper accepts. Older
    // requests: always (default true).
    reviewRequired: {
      type: Boolean,
      default: true,
    },

    reason: {
      type: String,
      required: true,
      trim: true,
      minlength: 10,
      maxlength: 500,
    },

    status: {
      type: String,
      enum: HELP_STATUSES,
      default: "Pending Helper",
      index: true,
    },

    progress: { type: Number, min: 0, max: 100, default: 0 },
    completedAt: { type: Date, default: null },

    helperResponse: {
      decision: {
        type: String,
        enum: ["accepted", "declined"],
        default: null,
      },

      note: {
        type: String,
        trim: true,
        maxlength: 500,
        default: "",
      },

      respondedAt: {
        type: Date,
        default: null,
      },
    },

    managerResponse: {
      decision: {
        type: String,
        enum: ["approved", "rejected"],
        default: null,
      },

      note: {
        type: String,
        trim: true,
        maxlength: 500,
        default: "",
      },

      respondedBy: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        default: null,
      },

      respondedAt: {
        type: Date,
        default: null,
      },
    },

    revocation: {
      note: {
        type: String,
        trim: true,
        maxlength: 500,
        default: "",
      },

      revokedBy: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        default: null,
      },

      revokedAt: {
        type: Date,
        default: null,
      },
    },

    history: { type: [historySchema], default: [] },
    contributions: { type: [contributionSchema], default: [] },
  },
  {
    timestamps: true,
  }
);

// Prevent duplicate open requests for the same task,
// requester, and helper combination.
teamHelpRequestSchema.index(
  {
    task: 1,
    requestedBy: 1,
    helper: 1,
  },
  {
    unique: true,
    partialFilterExpression: {
      status: {
        $in: ["Pending Helper", "Pending Manager"],
      },
    },
  }
);

// Support manager and employee request listings.
teamHelpRequestSchema.index({
  manager: 1,
  status: 1,
  createdAt: -1,
});

teamHelpRequestSchema.index({
  requestedBy: 1,
  createdAt: -1,
});

teamHelpRequestSchema.index({
  helper: 1,
  createdAt: -1,
});

export default mongoose.model(
  "TeamHelpRequest",
  teamHelpRequestSchema
);
