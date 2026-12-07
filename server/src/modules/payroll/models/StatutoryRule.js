import mongoose from "mongoose";
import { RULE_KINDS, RULE_STATUSES } from "../services/statutoryRules.js";

// A statutory rule set, effective from a date (services/statutoryRules.js).
// Same for every company: PF, ESI and TDS are national; PT and LWF are per
// state. Any change puts it back to "Not verified" and bumps the version;
// a payroll run keeps a copy of the version it used.
const statutoryRuleSchema = new mongoose.Schema(
  {
    kind: { type: String, enum: RULE_KINDS, required: true },
    state: { type: String, trim: true, default: "" },
    stateKey: { type: String, default: "" },
    effectiveFrom: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    params: { type: mongoose.Schema.Types.Mixed, required: true },
    source: { type: String, trim: true, required: true, maxlength: 500 },
    version: { type: Number, default: 1 },
    status: { type: String, enum: RULE_STATUSES, default: "not_verified" },
    verifiedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    verifiedAt: { type: Date, default: null },
    // Who last created or changed it (can't verify their own change);
    // null for the seed.
    changedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    seeded: { type: Boolean, default: false },
    history: {
      type: [
        {
          _id: false,
          action: { type: String, enum: ["seeded", "created", "updated", "verified"] },
          version: Number,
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

statutoryRuleSchema.index({ kind: 1, stateKey: 1, effectiveFrom: 1 }, { unique: true });

export default mongoose.models.StatutoryRule || mongoose.model("StatutoryRule", statutoryRuleSchema);
