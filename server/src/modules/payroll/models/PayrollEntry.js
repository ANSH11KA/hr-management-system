import mongoose from "mongoose";
import { ONE_OFF_KINDS } from "../services/payrollEngine.js";

// One employee's line in a payroll run: the inputs used (a copy, so the
// payslip never changes when the employee record does) and the result of
// payrollEngine.calculatePayslip. Amounts in paise.
const oneOffSchema = new mongoose.Schema(
  {
    kind: { type: String, enum: ONE_OFF_KINDS, required: true },
    amount: { type: Number, required: true },
    reason: { type: String, required: true, trim: true, maxlength: 200 },
    by: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    at: { type: Date, default: Date.now },
  },
  { _id: true }
);

const payrollEntrySchema = new mongoose.Schema(
  {
    run: { type: mongoose.Schema.Types.ObjectId, ref: "PayrollRun", required: true },
    company: { type: mongoose.Schema.Types.ObjectId, ref: "Company", required: true },
    month: { type: String, required: true },
    employee: { type: mongoose.Schema.Types.ObjectId, ref: "Employee", required: true },
    // Employee details as they were (shown on the payslip).
    employeeSnapshot: { type: mongoose.Schema.Types.Mixed, default: {} },
    assignment: { type: mongoose.Schema.Types.Mixed, default: {} },
    attendance: { type: mongoose.Schema.Types.Mixed, default: {} },
    oneOffs: { type: [oneOffSchema], default: [] },
    tds: { type: Number, default: 0 },
    carryOvers: { type: mongoose.Schema.Types.Mixed, default: [] },
    result: { type: mongoose.Schema.Types.Mixed, default: null },
    blocking: { type: Number, default: 0 },
    warnings: { type: Number, default: 0 },
    // Visible to the employee once the run is locked.
    published: { type: Boolean, default: false },
    publishedAt: { type: Date, default: null },
  },
  { timestamps: true, minimize: false }
);

payrollEntrySchema.index({ run: 1, employee: 1 }, { unique: true });
payrollEntrySchema.index({ employee: 1, month: -1 });

export default mongoose.models.PayrollEntry || mongoose.model("PayrollEntry", payrollEntrySchema);
