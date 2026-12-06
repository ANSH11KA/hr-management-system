import mongoose from "mongoose";

import LeaveBalance from "../models/LeaveBalance.js";
import LeaveTransaction from "../models/LeaveTransaction.js";
import { LEGACY_LEDGER_TYPE, typeCodeOf } from "./leaveTypeRules.js";
import { allocateDays, allocationKey, roundDays } from "./leaveRules.js";

// The leave ledger: balances per employee and leave type, and the entries
// for allocating and reversing a request. Every function that writes takes
// the caller's transaction session and locks the employee's ledger first.

const httpError = (statusCode, message) => Object.assign(new Error(message), { statusCode });

const idOf = (value) => String(value?._id || value || "");

// Serialise ledger writes per employee: concurrent transactions that
// increment the same document conflict, and withTransaction retries one.
export const lockLedger = (employeeId, session) =>
  LeaveBalance.updateOne(
    { employee: employeeId },
    { $inc: { ledgerVersion: 1 }, $setOnInsert: { employee: employeeId } },
    { upsert: true, session }
  );

// Map(employeeId -> Map(code -> balance)).
export const getBalances = async (employeeIds, session = null) => {
  const ids = [...new Set(employeeIds.map(idOf))].filter(Boolean).map((id) => new mongoose.Types.ObjectId(id));
  const result = new Map(ids.map((id) => [String(id), new Map()]));
  if (!ids.length) return result;
  const rows = await LeaveTransaction.aggregate([
    { $match: { employee: { $in: ids } } },
    {
      $group: {
        _id: { employee: "$employee", code: { $ifNull: ["$leaveType", LEGACY_LEDGER_TYPE] } },
        balance: { $sum: "$balanceChange" },
      },
    },
  ]).session(session);
  for (const row of rows) {
    result.get(String(row._id.employee)).set(row._id.code, roundDays(row.balance));
  }
  return result;
};

export const getBalance = async (employeeId, code, session = null) =>
  (await getBalances([employeeId], session)).get(idOf(employeeId))?.get(code) || 0;

// Write ledger entries in order (array form so the session applies).
export const postEntries = (entries, session) =>
  entries.length ? LeaveTransaction.create(entries, { session, ordered: true }) : [];

// A credit (or a debit, with negative days) to one leave type, with the
// running balance filled in. The ledger must already be locked.
export const creditEntry = ({ employee, code, days, balance, ...fields }) => ({
  employee,
  leaveType: code,
  direction: days >= 0 ? "CREDIT" : "DEBIT",
  days: Math.abs(roundDays(days)),
  balanceChange: roundDays(days),
  balanceBefore: roundDays(balance),
  balanceAfter: roundDays(balance + days),
  ...fields,
});

// Allocate an approved request: paid days from its leave type's balance,
// the rest LOP. Sets requestedDays / paidDays / unpaidDays and the
// allocation fields on `leave` (the caller saves it).
//   requestedDays  working days of the request (from the work calendar)
//   types          Map(code -> leave type)
export const allocateRequest = async (leave, { requestedDays, types, userId, session, description }) => {
  const code = typeCodeOf(leave.leaveType);
  const leaveType = types.get(code);
  if (!leaveType) throw httpError(400, `Unknown leave type ${code}.`);

  await lockLedger(leave.employee, session);
  const balance = await getBalance(leave.employee, code, session);
  const { paidDays, lopDays } = allocateDays({ leaveType, requestedDays, balance });

  const version = Number(leave.allocationVersion || 0);
  const key = allocationKey(leave._id, version);
  const after = roundDays(balance - paidDays);
  const entries = [];
  if (paidDays > 0) {
    entries.push({
      employee: leave.employee,
      leaveType: code,
      leaveRequest: leave._id,
      type: "PAID_LEAVE",
      direction: "DEBIT",
      days: paidDays,
      balanceChange: -paidDays,
      balanceBefore: balance,
      balanceAfter: after,
      idempotencyKey: `${key}:paid`,
      description: `${leaveType.name} used for approved leave.${description ? ` ${description}` : ""}`,
      createdBy: userId,
    });
  }
  if (lopDays > 0) {
    entries.push({
      employee: leave.employee,
      leaveType: code,
      leaveRequest: leave._id,
      type: "UNPAID_LEAVE",
      direction: "INFO",
      days: lopDays,
      balanceChange: 0,
      balanceBefore: after,
      balanceAfter: after,
      idempotencyKey: `${key}:unpaid`,
      description: `Loss of pay (${leaveType.paid ? "beyond the balance" : `${leaveType.name} is unpaid`}).${description ? ` ${description}` : ""}`,
      createdBy: userId,
    });
  }
  await postEntries(entries, session);

  leave.requestedDays = roundDays(requestedDays);
  leave.paidDays = paidDays;
  leave.unpaidDays = lopDays;
  leave.allocationVersion = version;
  leave.allocationStatus = "Allocated";
  leave.allocatedAt = new Date();
  leave.allocatedBy = userId;
  return { paidDays, lopDays, balanceBefore: balance, balanceAfter: after };
};

// Reverse a request's current allocation: one REVERSAL per original entry,
// the paid days go back to the balance. Keeps paidDays / unpaidDays on the
// request for the record; bumps allocationVersion for the next allocation.
export const reverseAllocation = async (leave, { userId, session, description }) => {
  if (leave.allocationStatus !== "Allocated") {
    throw httpError(409, "This leave request has no active allocation to reverse.");
  }
  await lockLedger(leave.employee, session);

  const version = Number(leave.allocationVersion || 0);
  const key = allocationKey(leave._id, version);
  const originals = await LeaveTransaction.find({
    leaveRequest: leave._id,
    idempotencyKey: { $in: [`${key}:paid`, `${key}:unpaid`] },
  }).session(session);
  const paid = originals.find((entry) => entry.type === "PAID_LEAVE");
  const unpaid = originals.find((entry) => entry.type === "UNPAID_LEAVE");

  // The ledger must match what the request says was allocated.
  const paidDays = roundDays(leave.paidDays);
  const unpaidDays = roundDays(leave.unpaidDays);
  if (roundDays(paid?.days) !== paidDays || roundDays(unpaid?.days) !== unpaidDays) {
    throw new Error(`Leave ${leave._id}: the ledger doesn't match the allocation. Nothing was changed.`);
  }
  if (originals.length && (await LeaveTransaction.exists({ originalTransaction: { $in: originals.map((entry) => entry._id) }, type: "REVERSAL" }).session(session))) {
    throw httpError(409, "This allocation has already been reversed.");
  }

  const entries = [];
  if (paid) {
    const code = paid.leaveType || LEGACY_LEDGER_TYPE;
    const balance = await getBalance(leave.employee, code, session);
    entries.push({
      employee: leave.employee,
      leaveType: code,
      leaveRequest: leave._id,
      originalTransaction: paid._id,
      type: "REVERSAL",
      direction: "CREDIT",
      days: paidDays,
      balanceChange: paidDays,
      balanceBefore: balance,
      balanceAfter: roundDays(balance + paidDays),
      idempotencyKey: `leave:${leave._id}:reversal:${version}:paid:${paid._id}`,
      description,
      createdBy: userId,
    });
  }
  if (unpaid) {
    const code = unpaid.leaveType || LEGACY_LEDGER_TYPE;
    const balance = roundDays((await getBalance(leave.employee, code, session)) + (paid && (paid.leaveType || LEGACY_LEDGER_TYPE) === code ? paidDays : 0));
    entries.push({
      employee: leave.employee,
      leaveType: code,
      leaveRequest: leave._id,
      originalTransaction: unpaid._id,
      type: "REVERSAL",
      direction: "INFO",
      days: unpaidDays,
      balanceChange: 0,
      balanceBefore: balance,
      balanceAfter: balance,
      idempotencyKey: `leave:${leave._id}:reversal:${version}:unpaid:${unpaid._id}`,
      description,
      createdBy: userId,
    });
  }
  await postEntries(entries, session);

  leave.allocationVersion = version + 1;
  leave.allocationStatus = "Reversed";
  return { restoredDays: paidDays };
};
