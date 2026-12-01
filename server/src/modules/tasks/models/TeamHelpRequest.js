
import mongoose from "mongoose";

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

    manager: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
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
      enum: [
        "Pending Helper",
        "Pending Manager",
        "Approved",
        "Declined by Helper",
        "Rejected by Manager",
        "Cancelled",
        "Revoked",
      ],
      default: "Pending Helper",
      index: true,
    },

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
