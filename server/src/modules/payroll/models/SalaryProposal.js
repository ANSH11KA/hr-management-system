import mongoose from "mongoose";

// A proposed first salary assignment for an employee who has none, made by
// scripts/proposeSalaryAssignments.js from what the old fields hold. HR
// reviews it and confirms (creating the assignment) or rejects it; nothing
// is assigned without that.
const salaryProposalSchema = new mongoose.Schema(
  {
    employee: { type: mongoose.Schema.Types.ObjectId, ref: "Employee", required: true },
    company: { type: mongoose.Schema.Types.ObjectId, ref: "Company", required: true },
    annualCtc: { type: Number, required: true, min: 1 },
    // Where the figure came from: annualCtc | salary_x12 | old_structure_x12.
    source: { type: String, enum: ["annual_ctc", "salary_x12", "old_structure_x12"], required: true },
    sourceNote: { type: String, default: "" },
    template: { type: mongoose.Schema.Types.ObjectId, ref: "SalaryTemplate", default: null },
    effectiveFrom: { type: String, required: true },
    status: { type: String, enum: ["pending", "confirmed", "rejected"], default: "pending" },
    decidedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    decidedAt: { type: Date, default: null },
    assignment: { type: mongoose.Schema.Types.ObjectId, ref: "SalaryAssignment", default: null },
    note: { type: String, default: "" },
  },
  { timestamps: true }
);

salaryProposalSchema.index({ employee: 1 }, { unique: true, partialFilterExpression: { status: "pending" }, name: "one_pending_proposal" });

export default mongoose.models.SalaryProposal || mongoose.model("SalaryProposal", salaryProposalSchema);
