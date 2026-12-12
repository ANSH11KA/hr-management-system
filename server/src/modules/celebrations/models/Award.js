import mongoose from "mongoose";

import { AWARD_TYPES, REASON_MAX, WITHDRAW_REASON_MAX } from "../services/awardRules.js";

// An award to one employee: Employee of the Week, Month or Year, for one
// period (services/awardRules.js). At most one active award per type and
// period (index below); a withdrawn one stays, marked, for the history.
// Every change is in AwardAudit.
const awardSchema = new mongoose.Schema(
  {
    employee: { type: mongoose.Schema.Types.ObjectId, ref: "Employee", required: true },
    type: { type: String, enum: AWARD_TYPES, required: true },
    periodKey: { type: String, required: true },
    periodStart: { type: String, required: true },
    periodEnd: { type: String, required: true },
    periodLabel: { type: String, required: true },
    reason: { type: String, trim: true, required: true, maxlength: REASON_MAX },
    status: { type: String, enum: ["active", "withdrawn"], default: "active" },
    givenBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    withdrawnBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    withdrawnAt: { type: Date, default: null },
    withdrawReason: { type: String, trim: true, maxlength: WITHDRAW_REASON_MAX, default: "" },
  },
  { timestamps: true, collection: "awards" }
);

awardSchema.index({ type: 1, periodKey: 1 }, { unique: true, partialFilterExpression: { status: "active" }, name: "one_active_award_per_period" });
awardSchema.index({ employee: 1, periodStart: -1 }, { name: "awards_by_employee" });
awardSchema.index({ status: 1, periodEnd: 1 }, { name: "awards_current" });

export default mongoose.models.Award || mongoose.model("Award", awardSchema);
