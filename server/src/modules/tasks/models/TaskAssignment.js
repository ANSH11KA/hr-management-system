
import mongoose from "mongoose";

// =====================================================
// TASK BREAKDOWN STEP SCHEMA
// =====================================================

const breakdownStepSchema = new mongoose.Schema(
  {
    order: {
      type: Number,
      default: 1,
      min: 1,
    },

    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 150,
    },

    description: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: "",
    },

    date: {
      type: String,
      required: true,
      match: /^\d{4}-\d{2}-\d{2}$/,
    },

    startTime: {
      type: String,
      required: true,
      match: /^([01]\d|2[0-3]):[0-5]\d$/,
    },

    endTime: {
      type: String,
      required: true,
      match: /^([01]\d|2[0-3]):[0-5]\d$/,
    },

    status: {
      type: String,
      enum: [
        "Incomplete",
        "In Progress",
        "Completed",
        "On Hold",
      ],
      default: "Incomplete",
    },

    blocker: {
      hasBlocker: {
        type: Boolean,
        default: false,
      },

      description: {
        type: String,
        trim: true,
        maxlength: 1000,
        default: "",
      },

      resolutionPlan: {
        type: String,
        trim: true,
        maxlength: 1000,
        default: "",
      },

      status: {
        type: String,
        enum: ["Open", "Resolved"],
        default: "Open",
      },

      resolutionNote: {
        type: String,
        trim: true,
        maxlength: 1000,
        default: "",
      },
    },

    employeeRemark: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: "",
    },

    managerRemark: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: "",
    },

    managerRemarkAt: {
      type: Date,
      default: null,
    },

    managerRemarkBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
  },
  {
    _id: true,
  }
);


// The task's history. Older entries have only actor (Employee), action and
// details; newer ones also name the user (HR accounts may have no
// employee profile) and, for status changes, from and to.
export const TASK_ACTIONS = Object.freeze([
  "progress_updated",
  "breakdown_updated",
  "created",
  "edited",
  "status_changed",
  "reopened",
  "helper_added",
  "comment_added",
  "attachment_added",
  "attachment_removed",
  "deactivated",
]);

const taskActivitySchema = new mongoose.Schema(
  {
    actor: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Employee",
      default: null,
    },

    actorUser: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },

    action: {
      type: String,
      enum: TASK_ACTIONS,
      required: true,
    },

    fromStatus: {
      type: String,
      default: null,
    },

    toStatus: {
      type: String,
      default: null,
    },

    details: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: "",
    },

    createdAt: {
      type: Date,
      default: Date.now,
    },
  },
  {
    _id: true,
  }
);


// =====================================================
// TASK ASSIGNMENT SCHEMA
// =====================================================

const taskAssignmentSchema = new mongoose.Schema(
  {
    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 150,
    },

    description: {
      type: String,
      trim: true,
      maxlength: 2000,
      default: "",
    },

    assignedTo: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Employee",
      required: true,
      index: true,
    },

    assignedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    isSelfAssigned: {
      type: Boolean,
      default: false,
      index: true,
    },

    // Who assigned it: "self", "manager" (from a team scope) or "hr"
    // (organisation scope). null on tasks created before this field.
    assignedByKind: {
      type: String,
      enum: ["self", "manager", "hr", null],
      default: null,
    },

    // YYYY-MM-DD (IST). null on tasks created before this field.
    startDate: {
      type: String,
      default: null,
      match: /^\d{4}-\d{2}-\d{2}$/,
    },

helpers: [
  {
    employee: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Employee",
      required: true,
    },

    approvedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    approvedAt: {
      type: Date,
      default: Date.now,
    },
  },
],
    activityHistory: {
      type: [taskActivitySchema],
      default: [],
    },

    dueDate: {
      type: Date,
      required: true,
    },

    priority: {
      type: String,
      enum: ["Low", "Medium", "High", "Urgent"],
      default: "Medium",
    },

    status: {
      type: String,
      enum: [
        "Pending",
        "In Progress",
        "Completed",
        "On Hold",
      ],
      default: "Pending",
    },

    progress: {
      type: Number,
      min: 0,
      max: 100,
      default: 0,
    },

    employeeRemarks: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: "",
    },

    // Employee task breakdown steps
    breakdown: {
      type: [breakdownStepSchema],
      default: [],
    },

    completedAt: {
      type: Date,
      default: null,
    },

    isActive: {
      type: Boolean,
      default: true,
    },
  },
  {
    timestamps: true,
  }
);

// =====================================================
// INDEXES
// =====================================================

taskAssignmentSchema.index({
  assignedTo: 1,
  status: 1,
  dueDate: 1,
});

taskAssignmentSchema.index({
  assignedBy: 1,
  createdAt: -1,
});

// =====================================================
// MODEL EXPORT
// =====================================================

export default mongoose.model(
  "TaskAssignment",
  taskAssignmentSchema
);
