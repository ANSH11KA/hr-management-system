import mongoose from "mongoose";

// A payroll run: one per company and month (unique). Statuses in order:
//   draft -> calculated -> under_review -> approved -> locked
// Recalculating is allowed until approval (under review goes back to
// calculated). The approver must not be anyone who prepared it. Locked is
// final: the run and its payslips never change.
//
// snapshot: what the calculation used (settings, the statutory rule
// versions with their verification, the components), so every payslip can
// be explained and re-rendered from the run alone.
export const RUN_STATUSES = Object.freeze(["draft", "calculated", "under_review", "approved", "locked"]);
export const RUN_STATUS_LABELS = Object.freeze({ draft: "Draft", calculated: "Calculated", under_review: "Under review", approved: "Approved", locked: "Locked" });

const ruleSnapshot = new mongoose.Schema(
  {
    rule: { type: mongoose.Schema.Types.ObjectId, ref: "StatutoryRule" },
    kind: String,
    state: { type: String, default: "" },
    effectiveFrom: String,
    version: Number,
    params: mongoose.Schema.Types.Mixed,
    source: String,
    status: String,
    verifiedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    verifiedByName: { type: String, default: "" },
    verifiedAt: { type: Date, default: null },
  },
  { _id: false, minimize: false }
);

const payrollRunSchema = new mongoose.Schema(
  {
    company: { type: mongoose.Schema.Types.ObjectId, ref: "Company", required: true },
    month: { type: String, required: true, match: /^\d{4}-(0[1-9]|1[0-2])$/ },
    status: { type: String, enum: RUN_STATUSES, default: "draft" },
    paymentDate: { type: String, default: "" },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    // Everyone who created, calculated or changed an input: none of them
    // may approve.
    preparers: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
    calculatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    calculatedAt: { type: Date, default: null },
    submittedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    submittedAt: { type: Date, default: null },
    approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    approvedAt: { type: Date, default: null },
    lockedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    lockedAt: { type: Date, default: null },
    // Set while a calculation runs, so two can't run at once.
    calculatingSince: { type: Date, default: null },
    snapshot: {
      // Company details for the payslip header, as they were.
      company: { type: mongoose.Schema.Types.Mixed, default: null },
      settings: { type: mongoose.Schema.Types.Mixed, default: null },
      rules: { type: [ruleSnapshot], default: [] },
      components: { type: mongoose.Schema.Types.Mixed, default: null },
      // Approved on hrms_dev with rules not verified (PAYROLL_ALLOW_UNVERIFIED_RULES).
      unverifiedAtApproval: { type: [String], default: [] },
    },
    totals: {
      employees: { type: Number, default: 0 },
      gross: { type: Number, default: 0 },
      deductions: { type: Number, default: 0 },
      net: { type: Number, default: 0 },
      employer: { type: Number, default: 0 },
      blocking: { type: Number, default: 0 },
      warnings: { type: Number, default: 0 },
    },
    // Employees left out of the run, and why (no salary for the month, ...).
    excluded: {
      type: [{ _id: false, employee: { type: mongoose.Schema.Types.ObjectId, ref: "Employee" }, employeeId: String, name: String, reason: String }],
      default: [],
    },
    history: {
      type: [
        {
          _id: false,
          action: String,
          from: { type: String, default: "" },
          to: { type: String, default: "" },
          at: { type: Date, default: Date.now },
          by: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
          note: { type: String, default: "" },
        },
      ],
      default: [],
    },
  },
  { timestamps: true, minimize: false }
);

payrollRunSchema.index({ company: 1, month: 1 }, { unique: true, name: "one_run_per_company_month" });
payrollRunSchema.index({ status: 1, "snapshot.rules.rule": 1 });

export default mongoose.models.PayrollRun || mongoose.model("PayrollRun", payrollRunSchema);
