import mongoose from "mongoose";

// A salary structure template (services/structureRules.js): the
// components a company pays and how each is calculated. Assignments keep
// a copy of the lines they were made with, so editing a template never
// changes an existing salary.
const lineSchema = new mongoose.Schema(
  {
    component: { type: mongoose.Schema.Types.ObjectId, ref: "SalaryComponent", required: true },
    code: { type: String, required: true },
    name: { type: String, required: true },
    type: { type: String, enum: ["earning", "deduction"], required: true },
    calculation: { type: String, enum: ["fixed", "percent_of_basic", "percent_of_gross", "remainder"], required: true },
    rate: { type: String, default: "" },
    amount: { type: Number, default: 0 },
  },
  { _id: false }
);

const salaryTemplateSchema = new mongoose.Schema(
  {
    company: { type: mongoose.Schema.Types.ObjectId, ref: "Company", required: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 80 },
    description: { type: String, trim: true, default: "", maxlength: 500 },
    lines: { type: [lineSchema], default: [] },
    isDefault: { type: Boolean, default: false },
    active: { type: Boolean, default: true },
    history: {
      type: [
        {
          _id: false,
          action: { type: String, enum: ["created", "updated", "archived", "restored", "made_default"] },
          at: { type: Date, default: Date.now },
          by: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
        },
      ],
      default: [],
    },
  },
  { timestamps: true }
);

salaryTemplateSchema.index({ company: 1, name: 1 }, { unique: true, collation: { locale: "en", strength: 2 } });

export const templateLineSchema = lineSchema;
export default mongoose.models.SalaryTemplate || mongoose.model("SalaryTemplate", salaryTemplateSchema);
