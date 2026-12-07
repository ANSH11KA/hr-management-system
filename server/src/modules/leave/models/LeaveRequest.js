
import mongoose from "mongoose";

import { LEAVE_TYPE_CODE_PATTERN, isLegacyLeaveTypeName } from "../services/leaveTypeRules.js";
import { LEVEL_KINDS } from "../services/approvalChainRules.js";


const leaveReviewSchema = new mongoose.Schema(
  {
    reviewer: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    reviewerRole: {
      type: String,
      enum: ["hr", "manager"],
      required: true,
    },

    status: {
      type: String,
      enum: ["Approved", "Rejected"],
      required: true,
    },

    note: {
      type: String,
      maxlength: 1000,
      trim: true,
      default: "",
    },

    reviewedAt: {
      type: Date,
      default: Date.now,
    },

    isOverride: {
      type: Boolean,
      default: false,
    },

    // With an approval chain: the stage decided (label), and whether HR
    // decided it in place of its approver.
    stageLabel: {
      type: String,
      trim: true,
      default: "",
    },

    viaFallback: {
      type: Boolean,
      default: false,
    },
  },
  { _id: true }
);

// A level of the approval chain the request was created with
// (services/approvalChainRules.js).
const approvalStageSchema = new mongoose.Schema(
  {
    kind: { type: String, enum: LEVEL_KINDS, required: true },
    role: { type: mongoose.Schema.Types.ObjectId, ref: "Role", default: null },
    label: { type: String, trim: true, default: "" },
    status: { type: String, enum: ["Pending", "Approved", "Rejected", "Skipped"], default: "Pending" },
    decidedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    decidedAt: { type: Date, default: null },
    note: { type: String, trim: true, maxlength: 1000, default: "" },
    viaFallback: { type: Boolean, default: false },
  },
  { _id: false }
);

const leaveSchema = new mongoose.Schema(
  {
    employee: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Employee",
      required: true,
      index: true,
    },

    // A LeaveType code (EL, CL, SL, LOP, ...). Requests made before leave
    // types existed keep their name: Casual, Sick, Earned or Unpaid
    // (leaveTypeRules.LEGACY_LEAVE_TYPES maps them to codes).
    leaveType: {
      type: String,
      required: true,
      trim: true,
      validate: {
        validator: (value) => LEAVE_TYPE_CODE_PATTERN.test(value) || isLegacyLeaveTypeName(value),
        message: "Invalid leave type.",
      },
    },

    startDate: {
      type: Date,
      required: true,
    },

    endDate: {
      type: Date,
      required: true,
      validate: {
        validator: function (value) {
          return !this.startDate || value >= this.startDate;
        },
        message: "End date cannot be earlier than start date.",
      },
    },

    // FullDay = normal leave; HalfDay = 0.5 working day.
    dayType: {
      type: String,
      enum: ["FullDay", "HalfDay"],
      default: "FullDay",
    },

    // Relevant only for half-day requests.
    halfDaySession: {
      type: String,
      enum: ["FirstHalf", "SecondHalf", null],
      default: null,
    },

    reason: {
      type: String,
      required: true,
      maxlength: 500,
      trim: true,
    },

    status: {
      type: String,
      enum: ["Pending", "Approved", "Rejected", "Cancelled"],
      default: "Pending",
      index: true,
    },

    // Set when an approved request is allocated against leave balance.
    requestedDays: {
      type: Number,
      default: 0,
      min: 0,
    },

    paidDays: {
      type: Number,
      default: 0,
      min: 0,
    },

    unpaidDays: {
      type: Number,
      default: 0,
      min: 0,
    },

    allocationStatus: {
      type: String,
      enum: ["Pending", "Allocated", "Reversed"],
      default: "Pending",
    },
        // Incremented each time an approved leave is allocated.
    // Keeps transaction idempotency keys unique across override cycles.
    allocationVersion: {
      type: Number,
      default: 0,
      min: 0,
    },

    allocatedAt: {
      type: Date,
      default: null,
    },

    allocatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },

    reviewedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },

    reviewedAt: {
      type: Date,
      default: null,
    },

    reviewNote: {
      type: String,
      maxlength: 1000,
      trim: true,
      default: "",
    },
    reviewHistory: {
      type: [leaveReviewSchema],
      default: [],
    },

    // Approval chain snapshot; empty: the one-step review (manager, or HR
    // when there is none).
    approvalStages: {
      type: [approvalStageSchema],
      default: [],
    },

    // Users the current stage waits for (to list and notify; who may
    // decide is checked live). Empty with a pending stage: HR.
    currentApprovers: {
      type: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
      default: [],
      index: true,
    },

    // Set when the applicant cancels (pending, or approved before it starts).
    cancelledAt: {
      type: Date,
      default: null,
    },

    cancelledBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
  },
  { timestamps: true }
);

leaveSchema.index({ employee: 1, startDate: 1, endDate: 1 });
leaveSchema.index({ status: 1, startDate: 1, endDate: 1 });
leaveSchema.index({ employee: 1, allocationStatus: 1 });

const LeaveRequest =
  mongoose.models.LeaveRequest ||
  mongoose.model("LeaveRequest", leaveSchema);

export default LeaveRequest;
