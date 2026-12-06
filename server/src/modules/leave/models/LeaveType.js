import mongoose from "mongoose";

import { ACCRUAL_KINDS, LEAVE_TYPE_CODE_PATTERN } from "../services/leaveTypeRules.js";

// A configurable leave type (services/leaveTypeRules.js explains each
// field; DEFAULT_LEAVE_TYPES are inserted by ensureDefaultLeaveTypes()).
const leaveTypeSchema = new mongoose.Schema(
  {
    code: { type: String, required: true, trim: true, uppercase: true, match: LEAVE_TYPE_CODE_PATTERN, immutable: true },
    name: { type: String, required: true, trim: true, maxlength: 60 },
    description: { type: String, trim: true, maxlength: 300, default: "" },
    paid: { type: Boolean, required: true },
    accrual: {
      kind: { type: String, enum: ACCRUAL_KINDS, default: "none" },
      monthlyDays: { type: Number, min: 0, max: 5, default: 0 },
      joiningCutoffDay: { type: Number, min: 1, max: 31, default: 15 },
      halfDayWorth: { type: Number, min: 0, max: 1, default: 0.5 },
      fullDayWorth: { type: Number, min: 0, max: 2, default: 1 },
    },
    carryForward: {
      enabled: { type: Boolean, default: true },
      maxDays: { type: Number, min: 0, default: null },
    },
    expiresAfterDays: { type: Number, min: 1, default: null },
    allowNegative: { type: Boolean, default: false },
    maxDaysPerRequest: { type: Number, min: 0.5, default: null },
    includeProbation: { type: Boolean, default: true },
    isActive: { type: Boolean, default: true },
    sortOrder: { type: Number, default: 99 },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  },
  { timestamps: true }
);

leaveTypeSchema.index({ code: 1 }, { unique: true, name: "unique_leave_type_code" });

const LeaveType = mongoose.models.LeaveType || mongoose.model("LeaveType", leaveTypeSchema);

export default LeaveType;
