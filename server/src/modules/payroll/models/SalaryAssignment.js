import mongoose from "mongoose";
import { templateLineSchema } from "./SalaryTemplate.js";

// An employee's salary from a date: the single source of their CTC
// (Employee.annualCtc is kept in step). A revision closes the record in
// force (effectiveTo = the day before) and opens a new one, so the records
// of an employee never overlap and together are the full history.
//
// Amounts in paise. The history records what happened, who and when,
// never an amount.
const amountLine = new mongoose.Schema(
  {
    component: { type: mongoose.Schema.Types.ObjectId, ref: "SalaryComponent", default: null },
    code: { type: String, required: true },
    name: { type: String, required: true },
    amount: { type: Number, required: true },
  },
  { _id: false }
);

export const ASSIGNMENT_REASONS = Object.freeze(["joining", "revision", "promotion", "correction", "initial"]);

const salaryAssignmentSchema = new mongoose.Schema(
  {
    employee: { type: mongoose.Schema.Types.ObjectId, ref: "Employee", required: true },
    company: { type: mongoose.Schema.Types.ObjectId, ref: "Company", required: true },
    template: { type: mongoose.Schema.Types.ObjectId, ref: "SalaryTemplate", required: true },
    templateName: { type: String, default: "" },
    lines: { type: [templateLineSchema], default: [] },
    annualCtc: { type: Number, required: true, min: 1 },
    monthlyCtc: { type: Number, required: true },
    gross: { type: Number, required: true },
    earnings: { type: [amountLine], default: [] },
    employer: { type: [amountLine], default: [] },
    ctcRounding: { type: Number, default: 0 },
    deductions: { type: [amountLine], default: [] },
    estimatedNet: { type: Number, default: 0 },
    // What the split assumed.
    basis: {
      pfApplicable: { type: Boolean, default: false },
      esiApplicable: { type: Boolean, default: false },
      state: { type: String, default: "" },
      rules: [{ _id: false, rule: { type: mongoose.Schema.Types.ObjectId, ref: "StatutoryRule" }, kind: String, version: Number }],
    },
    effectiveFrom: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    effectiveTo: { type: String, default: null },
    status: { type: String, enum: ["active", "closed"], default: "active" },
    reason: { type: String, enum: ASSIGNMENT_REASONS, required: true },
    note: { type: String, trim: true, default: "", maxlength: 500 },
    revisionOf: { type: mongoose.Schema.Types.ObjectId, ref: "SalaryAssignment", default: null },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    history: {
      type: [
        {
          _id: false,
          action: { type: String, enum: ["assigned", "closed", "changed"] },
          at: { type: Date, default: Date.now },
          by: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
          note: { type: String, default: "" },
        },
      ],
      default: [],
    },
  },
  { timestamps: true }
);

salaryAssignmentSchema.index({ employee: 1, effectiveFrom: -1 });
// At most one open record per employee.
salaryAssignmentSchema.index({ employee: 1 }, { unique: true, partialFilterExpression: { status: "active" }, name: "one_active_assignment" });
salaryAssignmentSchema.index({ company: 1, status: 1 });

export default mongoose.models.SalaryAssignment || mongoose.model("SalaryAssignment", salaryAssignmentSchema);
