import mongoose from "mongoose";

import { makeAppendOnly } from "../../../shared/utils/appendOnly.js";

// Append-only audit trail of HR's leave-policy actions. Written in the same
// transaction as the change it records.
//   leave_type_updated   before / after in details
//   policy_start_set     details.from / details.to
//   backfill_applied     details: policyStartDate, credits, employees
//   balance_adjusted     employee, leaveType, details.days, reason
//   leave_reevaluated    employee, leaveRequest, details.before / after
export const LEAVE_AUDIT_ACTIONS = Object.freeze([
  "leave_type_updated",
  "policy_start_set",
  "backfill_applied",
  "balance_adjusted",
  "leave_reevaluated",
]);

const leaveAuditSchema = new mongoose.Schema(
  {
    action: { type: String, enum: LEAVE_AUDIT_ACTIONS, required: true, immutable: true },
    performedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, immutable: true },
    performedAt: { type: Date, required: true, default: Date.now, immutable: true },
    employee: { type: mongoose.Schema.Types.ObjectId, ref: "Employee", default: null, immutable: true },
    leaveType: { type: String, default: null, immutable: true },
    leaveRequest: { type: mongoose.Schema.Types.ObjectId, ref: "LeaveRequest", default: null, immutable: true },
    reason: { type: String, trim: true, maxlength: 500, default: "", immutable: true },
    details: { type: mongoose.Schema.Types.Mixed, default: null, immutable: true },
  },
  { collection: "leaveaudits", versionKey: false }
);

leaveAuditSchema.index({ performedAt: -1 }, { name: "leave_audit_recent" });
leaveAuditSchema.index({ employee: 1, performedAt: -1 }, { name: "leave_audit_by_employee" });

makeAppendOnly(leaveAuditSchema, "Leave audit");

const LeaveAudit = mongoose.models.LeaveAudit || mongoose.model("LeaveAudit", leaveAuditSchema);

export default LeaveAudit;
