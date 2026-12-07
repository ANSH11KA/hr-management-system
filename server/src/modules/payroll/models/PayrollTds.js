import mongoose from "mongoose";

// The TDS to deduct from an employee's pay for a month, entered or
// imported by HR (or copied from the labelled estimate). Paise. The
// history records who changed it, when and how; never the amount.
const payrollTdsSchema = new mongoose.Schema(
  {
    company: { type: mongoose.Schema.Types.ObjectId, ref: "Company", required: true },
    employee: { type: mongoose.Schema.Types.ObjectId, ref: "Employee", required: true },
    month: { type: String, required: true, match: /^\d{4}-(0[1-9]|1[0-2])$/ },
    amount: { type: Number, required: true, min: 0, validate: { validator: Number.isSafeInteger, message: "TDS must be whole paise." } },
    source: { type: String, enum: ["manual", "import", "estimate"], required: true },
    note: { type: String, trim: true, default: "", maxlength: 300 },
    history: {
      type: [{ _id: false, action: { type: String, enum: ["set", "changed", "imported", "from_estimate"] }, at: { type: Date, default: Date.now }, by: { type: mongoose.Schema.Types.ObjectId, ref: "User" } }],
      default: [],
    },
  },
  { timestamps: true }
);

payrollTdsSchema.index({ employee: 1, month: 1 }, { unique: true });
payrollTdsSchema.index({ company: 1, month: 1 });

export default mongoose.models.PayrollTds || mongoose.model("PayrollTds", payrollTdsSchema);
