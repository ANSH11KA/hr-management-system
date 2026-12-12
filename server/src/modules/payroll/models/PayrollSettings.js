import mongoose from "mongoose";
import { PAYROLL_MODES, PRORATION_BASES, ROUNDING_STEPS } from "../services/payrollSettingsRules.js";
import { ROUNDING_MODES } from "../services/money.js";

// A company's payroll settings (services/payrollSettingsRules.js), with a
// history of every change: who, when, which field from what to what.
const payrollSettingsSchema = new mongoose.Schema(
  {
    company: { type: mongoose.Schema.Types.ObjectId, ref: "Company", required: true, unique: true },
    prorationBasis: { type: String, enum: PRORATION_BASES, default: "calendar" },
    rounding: {
      mode: { type: String, enum: ROUNDING_MODES, default: "half_up" },
      step: { type: Number, enum: ROUNDING_STEPS, default: 100 },
    },
    paymentDay: { type: Number, min: 1, max: 28, default: 1 },
    mode: { type: String, enum: PAYROLL_MODES, default: "statutory" },
    deductAbsences: { type: Boolean, default: false },
    history: {
      type: [
        {
          _id: false,
          at: { type: Date, default: Date.now },
          by: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
          changes: [{ _id: false, field: String, from: mongoose.Schema.Types.Mixed, to: mongoose.Schema.Types.Mixed }],
        },
      ],
      default: [],
    },
  },
  { timestamps: true, minimize: false }
);

export default mongoose.models.PayrollSettings || mongoose.model("PayrollSettings", payrollSettingsSchema);
