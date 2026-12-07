// Carry-overs: the pay difference from changes in locked months, paid in
// the next run as an arrears (less LOP) or recovery (more LOP) line.
//
// For an employee and locked month: LOP paid = the locked run's LOP days,
// or the LOP after the last carry-over already paid; LOP now = the leave
// module's feed today. The amount is, per structure earning of the locked
// payslip, the paid share at the new paid days less the paid share at the
// old ones, with the locked run's basis and rounding. Statutory
// deductions on arrears are not recalculated (the line is an earning or a
// deduction of its own).
import Employee from "../../employees/models/Employee.js";
import PayrollRun from "../models/PayrollRun.js";
import PayrollEntry from "../models/PayrollEntry.js";
import PayrollCarryOver from "../models/PayrollCarryOver.js";
import { objectId } from "../../../shared/validation/inputs.js";
import { prorateRounded, sum } from "./money.js";
import { runInputs, afterLock } from "./runService.js";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const monthLabel = (month) => `${MONTHS[Number(month.slice(5, 7)) - 1]} ${month.slice(0, 4)}`;
const SOURCE_LABELS = { regularisation: "regularised", manual_entry: "entered by HR", leave_approval: "leave approved", leave_override: "leave decision changed", leave_reevaluation: "leave re-evaluated" };

const dayList = (dates) => {
  const days = [...new Set(dates)].sort().map((d) => String(Number(d.slice(8, 10))));
  return days.length > 6 ? `${days.slice(0, 6).join(", ")} and ${days.length - 6} more` : days.join(", ");
};

// The line for one employee and locked month. Pure.
export const carryOverLine = ({ month, lockedEntry, settings, lopPaid, lopNow, records }) => {
  const employed = lockedEntry.result.days.employed;
  const basis = lockedEntry.result.days.basis;
  const paidOld = Math.max(0, employed - Math.min(lopPaid, employed));
  const paidNew = Math.max(0, employed - Math.min(lopNow, employed));
  const amount = sum((lockedEntry.assignment.earnings || []).map((line) => prorateRounded(line.amount, paidNew, basis, settings.rounding) - prorateRounded(line.amount, paidOld, basis, settings.rounding)));
  const dates = records.flatMap((r) => r.dates);
  const why = [...new Set(records.map((r) => r.reason || SOURCE_LABELS[r.source]).filter(Boolean))].join("; ");
  const days = Math.abs(paidNew - paidOld);
  const label = `${amount >= 0 ? "Arrears" : "Recovery"} for ${monthLabel(month)} (${dayList(dates)}): ${days} day${days === 1 ? "" : "s"} ${amount >= 0 ? "less" : "more"} LOP${why ? `, ${why}` : ""}`;
  return { amount, label, lopPaid, lopNow, month, ids: records.map((r) => r._id) };
};

// Map(employeeId -> [line]) for the pending carry-overs of locked months
// before `beforeMonth`. Lines with no pay difference are kept (amount 0)
// so they are closed when the run is locked.
export const computeCarryOvers = async (companyId, beforeMonth) => {
  const pending = await PayrollCarryOver.find({ company: companyId, status: "pending", month: { $lt: beforeMonth } }).sort({ createdAt: 1 }).lean();
  const out = new Map();
  if (!pending.length) return out;
  const groups = new Map();
  for (const record of pending) {
    const key = `${record.employee}|${record.month}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(record);
  }
  const runs = new Map();
  for (const [key, records] of groups) {
    const [employeeId, month] = key.split("|");
    if (!runs.has(month)) runs.set(month, await PayrollRun.findOne({ company: companyId, month, status: "locked" }).select("snapshot.settings").lean());
    const run = runs.get(month);
    if (!run) continue;
    const lockedEntry = await PayrollEntry.findOne({ run: run._id, employee: employeeId }).select("attendance result assignment").lean();
    if (!lockedEntry) continue;
    const lastApplied = await PayrollCarryOver.findOne({ employee: employeeId, month, status: "applied", lopAfter: { $ne: null } }).sort({ appliedAt: -1 }).select("lopAfter").lean();
    const lopPaid = lastApplied ? lastApplied.lopAfter : Number(lockedEntry.attendance?.lopDays || 0);
    const employee = await Employee.findById(employeeId).select("joiningDate employment.lastWorkingDate company locationId").lean();
    if (!employee) continue;
    const lop = await runInputs.lop([employee], month);
    const lopNow = Number(lop.get(String(employee._id))?.lopDays || 0);
    const line = carryOverLine({ month, lockedEntry, settings: run.snapshot.settings, lopPaid, lopNow, records });
    if (!out.has(employeeId)) out.set(employeeId, []);
    out.get(employeeId).push(line);
  }
  return out;
};

runInputs.carryOvers = computeCarryOvers;

// After a run is locked: the carry-overs it paid are applied.
afterLock.handlers.push(async (run) => {
  const entries = await PayrollEntry.find({ run: run._id, "carryOvers.0": { $exists: true } }).select("carryOvers").lean();
  const at = new Date();
  for (const entry of entries) {
    for (const line of entry.carryOvers) {
      await PayrollCarryOver.updateMany(
        { _id: { $in: line.ids }, status: "pending" },
        { $set: { status: "applied", appliedRun: run._id, appliedMonth: run.month, appliedAt: at, lopAfter: line.lopNow } }
      );
    }
  }
});

// GET /payroll/carry-overs?companyId= : pending ones with what the next run
// would pay, and the last applied ones.
export const listCarryOvers = async (query = {}) => {
  objectId(query.companyId, { label: "Company", required: true });
  const [pending, applied] = [
    await PayrollCarryOver.find({ company: query.companyId, status: "pending" })
      .populate({ path: "employee", select: "employeeId personal.firstName personal.lastName" })
      .populate("by", "name")
      .sort({ month: 1, createdAt: 1 })
      .lean(),
    await PayrollCarryOver.find({ company: query.companyId, status: "applied" })
      .populate({ path: "employee", select: "employeeId personal.firstName personal.lastName" })
      .sort({ appliedAt: -1 })
      .limit(50)
      .lean(),
  ];
  const preview = await computeCarryOvers(query.companyId, "9999-12");
  const lineFor = new Map();
  for (const lines of preview.values()) for (const line of lines) for (const id of line.ids) lineFor.set(String(id), line);
  return {
    pending: pending.map((record) => ({ ...record, preview: lineFor.get(String(record._id)) || null })),
    applied,
  };
};
