import mongoose from "mongoose";

import { REGULARISATION_STATUSES, REGULARISATION_TYPES } from "../services/regularisationRules.js";

const isTimesRequest = function () {
  return this.type !== "full_day";
};

// A request to correct a past attendance day (services/regularisationRules.js).
// On approval the times are written to the day's Attendance record;
// `previous` keeps what the record held before, for the audit trail.

const previousSchema = new mongoose.Schema(
  {
    existed: { type: Boolean, default: false },
    checkInAt: { type: Date, default: null },
    checkOutAt: { type: Date, default: null },
    workingMinutes: { type: Number, default: 0 },
    status: { type: String, default: null },
    isLate: { type: Boolean, default: false },
    flags: { type: [String], default: [] },
  },
  { _id: false }
);

const regularisationSchema = new mongoose.Schema(
  {
    employee: { type: mongoose.Schema.Types.ObjectId, ref: "Employee", required: true, index: true },

    // Business date (IST) being corrected.
    date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },

    // "times": new check-in / check-out; "full_day": raise a Half day to
    // Full day (no times; only HR approves).
    type: { type: String, enum: REGULARISATION_TYPES, default: "times" },

    checkInAt: { type: Date, required: isTimesRequest, default: null },
    checkOutAt: { type: Date, required: isTimesRequest, default: null },
    reason: { type: String, required: true, trim: true, minlength: 5, maxlength: 500 },

    status: { type: String, enum: REGULARISATION_STATUSES, default: "Pending", index: true },

    // "employee": asked by the employee; "hr": entered by HR for the
    // employee (manual entry), approved when created. requestedBy is
    // whoever created it.
    source: { type: String, enum: ["employee", "hr"], default: "employee" },

    requestedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },

    reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    reviewedAt: { type: Date, default: null },
    reviewNote: { type: String, trim: true, maxlength: 1000, default: "" },

    // Set on approval.
    attendance: { type: mongoose.Schema.Types.ObjectId, ref: "Attendance", default: null },
    previous: { type: previousSchema, default: null },
  },
  { timestamps: true }
);

// One open request per employee and day.
regularisationSchema.index(
  { employee: 1, date: 1 },
  { unique: true, name: "one_pending_regularisation_per_day", partialFilterExpression: { status: "Pending" } }
);
regularisationSchema.index({ status: 1, date: -1 });

export default mongoose.model("AttendanceRegularisation", regularisationSchema);
