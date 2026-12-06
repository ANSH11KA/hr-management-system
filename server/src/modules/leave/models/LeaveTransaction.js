import mongoose from "mongoose";

import { makeAppendOnly } from "../../../shared/utils/appendOnly.js";

// The leave ledger. Append-only: balances are the sum of balanceChange per
// employee and leave type (services/leaveRules.js balancesFromLedger).
// Entries made before leave types existed have no leaveType and belong to
// EL (the single earned balance of that time).
//
//   MONTHLY_CREDIT   +EL on the 1st of a month (job or backfill); month set
//   COMP_OFF_CREDIT  +CL for a day worked on a weekly off / holiday;
//                    attendance set
//   PAID_LEAVE       debit for the paid part of an approved request
//   UNPAID_LEAVE     INFO (0 change): the LOP part of an approved request
//   REVERSAL         undoes one entry (originalTransaction): cancel, HR
//                    override, re-evaluation
//   ADJUSTMENT       HR, with a reason (also in LeaveAudit)
//   OPENING          not written any more; kept for old data
const leaveTransactionSchema = new mongoose.Schema(
  {
    employee: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Employee",
      required: true,
      index: true,
    },

    // Leave type code (LeaveType.code). null = EL (older entries).
    leaveType: {
      type: String,
      default: null,
      trim: true,
    },

    leaveRequest: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "LeaveRequest",
      default: null,
    },

    // The day a comp-off credit is for.
    attendance: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Attendance",
      default: null,
    },

    // Used to connect a reversal to the original transaction.
    originalTransaction: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "LeaveTransaction",
      default: null,
    },

    type: {
      type: String,
      enum: [
        "OPENING",
        "MONTHLY_CREDIT",
        "COMP_OFF_CREDIT",
        "PAID_LEAVE",
        "UNPAID_LEAVE",
        "ADJUSTMENT",
        "REVERSAL",
      ],
      required: true,
    },

    direction: {
      type: String,
      enum: ["CREDIT", "DEBIT", "INFO"],
      required: true,
    },

    // Always a positive number. direction determines its meaning.
    days: {
      type: Number,
      required: true,
      min: 0,
    },

    // Actual change to the balance of leaveType.
    // Example: +1 for a credit, -0.5 for paid leave, 0 for unpaid leave.
    balanceChange: {
      type: Number,
      required: true,
    },

    // The leave type's balance around this entry. Can be negative for
    // older EL entries (paid leave recorded before any credit existed).
    balanceBefore: {
      type: Number,
      required: true,
    },

    balanceAfter: {
      type: Number,
      required: true,
    },

    month: {
      type: String,
      default: null,
      match: [/^\d{4}-\d{2}$/, "Month must use YYYY-MM format."],
    },

    idempotencyKey: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },

    description: {
      type: String,
      trim: true,
      default: "",
      maxlength: 500,
    },

    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
  },
  { timestamps: true }
);

leaveTransactionSchema.index({ employee: 1, createdAt: -1 });
leaveTransactionSchema.index({ leaveRequest: 1, createdAt: -1 });
leaveTransactionSchema.index({ employee: 1, type: 1, month: 1 });
leaveTransactionSchema.index({ employee: 1, leaveType: 1 });
leaveTransactionSchema.index({ attendance: 1 }, { partialFilterExpression: { attendance: { $type: "objectId" } } });

makeAppendOnly(leaveTransactionSchema, "Leave ledger");

const LeaveTransaction =
  mongoose.models.LeaveTransaction ||
  mongoose.model("LeaveTransaction", leaveTransactionSchema);

export default LeaveTransaction;
