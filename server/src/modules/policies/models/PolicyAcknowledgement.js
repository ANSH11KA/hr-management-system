import mongoose from "mongoose";

// An employee's acknowledgement of one version of a policy. One per
// policy, version and employee; a new version needs a new one.
const policyAcknowledgementSchema = new mongoose.Schema(
  {
    policy: { type: mongoose.Schema.Types.ObjectId, ref: "Policy", required: true },
    version: { type: Number, required: true, min: 1 },
    employee: { type: mongoose.Schema.Types.ObjectId, ref: "Employee", required: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    acknowledgedAt: { type: Date, required: true, default: Date.now },
  },
  { timestamps: true }
);

policyAcknowledgementSchema.index({ policy: 1, version: 1, employee: 1 }, { unique: true, name: "one_ack_per_version" });
policyAcknowledgementSchema.index({ employee: 1, policy: 1 });

export default mongoose.models.PolicyAcknowledgement || mongoose.model("PolicyAcknowledgement", policyAcknowledgementSchema);
