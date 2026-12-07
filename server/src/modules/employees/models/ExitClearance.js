import mongoose from "mongoose";

import { ITEM_STATUSES } from "../services/exitClearanceRules.js";

// An employee's exit clearance (services/exitClearanceRules.js). Opens
// when notice starts (or when HR starts it), is cancelled if the notice is
// withdrawn, and is completed when the exit is recorded: cleared, or with
// HR's override reason. One open clearance per employee.

const itemSchema = new mongoose.Schema(
  {
    key: { type: String, required: true },
    label: { type: String, required: true, trim: true, maxlength: 80 },
    // The DSC item: its status is worked out from the tokens' custody.
    automatic: { type: Boolean, default: false },
    status: { type: String, enum: ITEM_STATUSES, default: "Pending" },
    note: { type: String, trim: true, maxlength: 500, default: "" },
    by: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    at: { type: Date, default: null },
  },
  { _id: false }
);

const exitClearanceSchema = new mongoose.Schema(
  {
    employee: { type: mongoose.Schema.Types.ObjectId, ref: "Employee", required: true, index: true },
    company: { type: mongoose.Schema.Types.ObjectId, ref: "Company", default: null },
    status: { type: String, enum: ["Open", "Completed", "Cancelled"], default: "Open" },
    items: { type: [itemSchema], default: [] },
    startedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    startedAt: { type: Date, default: Date.now },
    closedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    closedAt: { type: Date, default: null },
    // Set when the exit was recorded without a complete clearance.
    overrideReason: { type: String, trim: true, maxlength: 1000, default: "" },
  },
  { timestamps: true }
);

exitClearanceSchema.index(
  { employee: 1 },
  { unique: true, name: "one_open_exit_clearance", partialFilterExpression: { status: "Open" } }
);

const ExitClearance = mongoose.models.ExitClearance || mongoose.model("ExitClearance", exitClearanceSchema);

export default ExitClearance;
