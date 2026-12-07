import mongoose from "mongoose";

// A change to attendance or leave in a locked payroll month, made through
// its normal approval (regularisation, HR manual entry, leave approval,
// override or re-evaluation). The locked run never changes: the next run
// pays the difference in loss of pay as an arrears or recovery line naming
// the dates and reason (services/carryOverService.js).
export const CARRY_OVER_SOURCES = Object.freeze(["regularisation", "manual_entry", "leave_approval", "leave_override", "leave_reevaluation"]);

const payrollCarryOverSchema = new mongoose.Schema(
  {
    company: { type: mongoose.Schema.Types.ObjectId, ref: "Company", required: true },
    employee: { type: mongoose.Schema.Types.ObjectId, ref: "Employee", required: true },
    // The locked month the change is in.
    month: { type: String, required: true },
    dates: { type: [String], default: [] },
    source: { type: String, enum: CARRY_OVER_SOURCES, required: true },
    sourceId: { type: mongoose.Schema.Types.ObjectId, default: null },
    reason: { type: String, trim: true, default: "", maxlength: 300 },
    by: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    status: { type: String, enum: ["pending", "applied"], default: "pending" },
    // Set when the run that paid it is locked.
    appliedRun: { type: mongoose.Schema.Types.ObjectId, ref: "PayrollRun", default: null },
    appliedMonth: { type: String, default: "" },
    appliedAt: { type: Date, default: null },
    // LOP days of the locked month after this was paid (the baseline for
    // any later change in the same month).
    lopAfter: { type: Number, default: null },
  },
  { timestamps: true }
);

payrollCarryOverSchema.index({ company: 1, status: 1, month: 1 });
payrollCarryOverSchema.index({ employee: 1, month: 1, status: 1 });

export default mongoose.models.PayrollCarryOver || mongoose.model("PayrollCarryOver", payrollCarryOverSchema);
