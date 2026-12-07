import mongoose from "mongoose";
import { CALCULATIONS, COMPONENT_TYPES } from "../services/componentRules.js";

// A company's salary component (services/componentRules.js). Amounts in
// paise; rates as decimal strings.
const salaryComponentSchema = new mongoose.Schema(
  {
    company: { type: mongoose.Schema.Types.ObjectId, ref: "Company", required: true },
    code: { type: String, required: true, trim: true, uppercase: true },
    name: { type: String, required: true, trim: true, maxlength: 60 },
    type: { type: String, enum: COMPONENT_TYPES, required: true },
    calculation: { type: String, enum: CALCULATIONS, required: true },
    rate: { type: String, default: "" },
    amount: { type: Number, default: 0, validate: { validator: Number.isSafeInteger, message: "Amount must be whole paise." } },
    taxable: { type: Boolean, default: false },
    pfWage: { type: Boolean, default: false },
    esiWage: { type: Boolean, default: false },
    statutoryKind: { type: String, default: "" },
    system: { type: Boolean, default: false },
    active: { type: Boolean, default: true },
    order: { type: Number, default: 1000 },
    history: {
      type: [
        {
          _id: false,
          action: { type: String, enum: ["created", "seeded", "updated"] },
          at: { type: Date, default: Date.now },
          by: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
          changes: [{ _id: false, field: String, from: mongoose.Schema.Types.Mixed, to: mongoose.Schema.Types.Mixed }],
        },
      ],
      default: [],
    },
  },
  { timestamps: true }
);

salaryComponentSchema.index({ company: 1, code: 1 }, { unique: true });

export default mongoose.models.SalaryComponent || mongoose.model("SalaryComponent", salaryComponentSchema);
