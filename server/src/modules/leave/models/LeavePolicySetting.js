import mongoose from "mongoose";

// Organisation-wide leave settings: one document, key "default".
//   policyStartDate  set by HR when applying the backfill; the monthly
//                    credit job does nothing until it is set
const leavePolicySettingSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, default: "default", immutable: true },
    policyStartDate: { type: String, default: null, match: /^\d{4}-\d{2}-\d{2}$/ },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  },
  { timestamps: true }
);

leavePolicySettingSchema.index({ key: 1 }, { unique: true, name: "unique_leave_policy_setting" });

const LeavePolicySetting =
  mongoose.models.LeavePolicySetting || mongoose.model("LeavePolicySetting", leavePolicySettingSchema);

export default LeavePolicySetting;
