import mongoose from "mongoose";

import { makeAppendOnly } from "../../../shared/utils/appendOnly.js";

// Append-only trail of every change to an award.
//   given      details: the award as given
//   updated    details.before / details.after (only the changed fields)
//   withdrawn  reason
export const AWARD_AUDIT_ACTIONS = Object.freeze(["given", "updated", "withdrawn"]);

const awardAuditSchema = new mongoose.Schema(
  {
    award: { type: mongoose.Schema.Types.ObjectId, ref: "Award", required: true, immutable: true },
    action: { type: String, enum: AWARD_AUDIT_ACTIONS, required: true, immutable: true },
    performedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, immutable: true },
    performedAt: { type: Date, required: true, default: Date.now, immutable: true },
    reason: { type: String, trim: true, maxlength: 300, default: "", immutable: true },
    details: { type: mongoose.Schema.Types.Mixed, default: null, immutable: true },
  },
  { collection: "awardaudits", versionKey: false }
);

awardAuditSchema.index({ award: 1, performedAt: 1 }, { name: "award_audit_by_award" });

makeAppendOnly(awardAuditSchema, "Award audit");

export default mongoose.models.AwardAudit || mongoose.model("AwardAudit", awardAuditSchema);
