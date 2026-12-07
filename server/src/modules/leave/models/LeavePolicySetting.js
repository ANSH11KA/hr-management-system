import mongoose from "mongoose";

import { LEVEL_KINDS } from "../services/approvalChainRules.js";

// Organisation-wide leave settings: one document, key "default".
//   policyStartDate  set by HR when applying the backfill; the monthly
//                    credit job does nothing until it is set
//   approvalChain    levels a request passes through
//                    (services/approvalChainRules.js); empty = the
//                    one-step review (manager, or HR when none)
const approvalLevelSchema = new mongoose.Schema(
  {
    kind: { type: String, enum: LEVEL_KINDS, required: true },
    role: { type: mongoose.Schema.Types.ObjectId, ref: "Role", default: null },
    label: { type: String, trim: true, default: "" },
  },
  { _id: false }
);

const leavePolicySettingSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, default: "default", immutable: true },
    policyStartDate: { type: String, default: null, match: /^\d{4}-\d{2}-\d{2}$/ },
    approvalChain: { type: [approvalLevelSchema], default: [] },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  },
  { timestamps: true }
);

leavePolicySettingSchema.index({ key: 1 }, { unique: true, name: "unique_leave_policy_setting" });

const LeavePolicySetting =
  mongoose.models.LeavePolicySetting || mongoose.model("LeavePolicySetting", leavePolicySettingSchema);

export default LeavePolicySetting;
