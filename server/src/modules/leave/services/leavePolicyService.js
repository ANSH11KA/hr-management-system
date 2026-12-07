import mongoose from "mongoose";
import { leaveDates, recordLockedChange } from "../../payroll/services/lockedChanges.js";

import Attendance from "../../attendance/models/Attendance.js";
import Employee from "../../employees/models/Employee.js";
import { loadEmployeeCalendars } from "../../attendance/services/workCalendar.js";
import LeaveAudit from "../models/LeaveAudit.js";
import LeavePolicySetting from "../models/LeavePolicySetting.js";
import LeaveRequest from "../models/LeaveRequest.js";
import LeaveTransaction from "../models/LeaveTransaction.js";
import { addDays, monthBounds } from "../../../shared/utils/rules.js";
import { todayStr } from "../../../shared/utils/time.js";
import { allocateRequest, creditEntry, getBalance, getBalances, lockLedger, postEntries, reverseAllocation } from "./leaveBalanceService.js";
import { getSubordinateIds } from "./leaveService.js";
import {
  COMP_OFF_REASONS,
  compOffCreditKey,
  dateKeyOf,
  isValidMonth,
  lopForMonth,
  monthlyCreditKey,
  planCompOffBatch,
  planMonthlyCreditBatch,
  planReevaluation,
  roundDays,
  validateAdjustment,
  validatePolicyStartDate,
} from "./leaveRules.js";
import { LEGACY_LEAVE_TYPES, typeCodeOf } from "./leaveTypeRules.js";
import { getLeaveTypes } from "./leaveTypeService.js";
import { notifyCompOffMismatches } from "./leaveNotifications.js";
import { logger } from "../../../shared/utils/logger.js";

// Leave policy operations (docs/LEAVE_POLICY.md); rules in leaveRules.js.
//   monthly EL credit job, backfill (preview / apply), comp-off credit job
//   HR adjustments, re-evaluation of approved leave recorded as unpaid
//   balance views (own / team / all), the monthly LOP feed

const httpError = (statusCode, message, fields) =>
  Object.assign(new Error(message), { statusCode, ...(fields ? { fields } : {}) });

const isId = (value) => mongoose.isValidObjectId(value) && String(value).length === 24;

const EMPLOYEE_FIELDS = "employeeId department personal.firstName personal.lastName user joiningDate employmentStatus employment.lastWorkingDate";

const nameOf = (employee) =>
  [employee?.personal?.firstName, employee?.personal?.lastName].filter(Boolean).join(" ") || employee?.user?.name || employee?.employeeId || "Employee";

const employeeView = (employee) =>
  employee && {
    _id: employee._id,
    employeeId: employee.employeeId,
    name: nameOf(employee),
    department: employee.department || "",
  };

const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const monthLabel = (month) => `${MONTH_NAMES[Number(month.slice(5, 7)) - 1]} ${month.slice(0, 4)}`;

// Runs fn(session) in a transaction.
const inTransaction = async (fn) => {
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      result = await fn(session);
    });
    return result;
  } finally {
    await session.endSession();
  }
};

// --------------------------------------------------
// Settings
// --------------------------------------------------

export const getPolicySetting = async (session = null) =>
  (await LeavePolicySetting.findOne({ key: "default" }).session(session).lean()) || { key: "default", policyStartDate: null };

// --------------------------------------------------
// Monthly EL credit (job and backfill)
// --------------------------------------------------

const monthlyType = (types) => [...types.values()].find((type) => type.isActive !== false && type.accrual?.kind === "monthly") || null;

// Months already credited, per employee, for one leave type.
const creditedMonths = async (employeeIds, code, session = null) => {
  const rows = await LeaveTransaction.aggregate([
    { $match: { employee: { $in: employeeIds }, leaveType: code, type: "MONTHLY_CREDIT", month: { $ne: null } } },
    { $group: { _id: "$employee", months: { $addToSet: "$month" } } },
  ]).session(session);
  return new Map(rows.map((row) => [String(row._id), new Set(row.months)]));
};

// The plan: [{ employee, months, days }] for active / probation employees.
export const planMonthlyCreditsFor = async ({ policyStartDate, today = todayStr(), employeeIds = null }) => {
  const types = await getLeaveTypes();
  const leaveType = monthlyType(types);
  if (!leaveType || !policyStartDate) return { leaveType, plans: [] };
  const filter = { employmentStatus: { $in: ["active", "probation"] } };
  if (employeeIds) filter._id = { $in: employeeIds };
  const employees = await Employee.find(filter).select(EMPLOYEE_FIELDS).populate("user", "name").lean();
  const credited = await creditedMonths(employees.map((employee) => employee._id), leaveType.code);
  return { leaveType, plans: planMonthlyCreditBatch({ employees, creditedByEmployee: credited, leaveType, policyStartDate, today }) };
};

// Credit one employee's months in one transaction. Months credited in the
// meantime (another run) are skipped, so this is idempotent per
// employee + month.
const creditMonths = (employee, months, leaveType, userId) =>
  inTransaction(async (session) => {
    await lockLedger(employee._id, session);
    const already = (await creditedMonths([employee._id], leaveType.code, session)).get(String(employee._id)) || new Set();
    const due = months.filter((month) => !already.has(month));
    if (!due.length) return 0;
    let balance = await getBalance(employee._id, leaveType.code, session);
    const days = roundDays(leaveType.accrual.monthlyDays);
    const entries = due.map((month) => {
      const entry = creditEntry({
        employee: employee._id,
        code: leaveType.code,
        days,
        balance,
        type: "MONTHLY_CREDIT",
        month,
        idempotencyKey: monthlyCreditKey(employee._id, leaveType.code, month),
        description: `${leaveType.name} for ${monthLabel(month)}.`,
        createdBy: userId,
      });
      balance = entry.balanceAfter;
      return entry;
    });
    await postEntries(entries, session);
    return entries.length;
  });

const applyPlans = async (plans, leaveType, userId) => {
  let credits = 0;
  const failed = [];
  for (const plan of plans) {
    try {
      credits += await creditMonths(plan.employee, plan.months, leaveType, userId);
    } catch (error) {
      logger.error(`Leave credit for employee ${plan.employee._id} failed`, { error: error });
      failed.push(String(plan.employee._id));
    }
  }
  return { credits, failed };
};

// The monthly EL job: credits every month due up to today (catches up if
// a run was missed). Does nothing until HR has set a policy start date.
export const runMonthlyCreditJob = async ({ today = todayStr(), dryRun = false } = {}) => {
  const { policyStartDate } = await getPolicySetting();
  if (!policyStartDate) return { today, skipped: "No policy start date set. HR sets it with the backfill.", credits: 0 };
  const { leaveType, plans } = await planMonthlyCreditsFor({ policyStartDate, today });
  if (!leaveType) return { today, skipped: "No active monthly-accrual leave type.", credits: 0 };
  const planned = plans.reduce((sum, plan) => sum + plan.months.length, 0);
  if (dryRun) return { today, dryRun: true, employees: plans.length, credits: planned };
  const { credits, failed } = await applyPlans(plans, leaveType, null);
  return { today, employees: plans.length, credits, failed };
};

const backfillView = ({ leaveType, plans }, policyStartDate) => ({
  policyStartDate,
  leaveType: leaveType && { code: leaveType.code, name: leaveType.name, monthlyDays: leaveType.accrual.monthlyDays },
  employees: plans.length,
  credits: plans.reduce((sum, plan) => sum + plan.months.length, 0),
  days: roundDays(plans.reduce((sum, plan) => sum + plan.days, 0)),
  rows: plans.map((plan) => ({
    employee: employeeView(plan.employee),
    joiningDate: dateKeyOf(plan.employee.joiningDate),
    from: plan.months[0],
    to: plan.months[plan.months.length - 1],
    months: plan.months.length,
    days: plan.days,
  })),
});

// POST /leave-policy/backfill/preview { policyStartDate }
export const previewBackfill = async (body = {}) => {
  const policyStartDate = validatePolicyStartDate(body.policyStartDate, todayStr());
  const current = await getPolicySetting();
  return {
    ...backfillView(await planMonthlyCreditsFor({ policyStartDate }), policyStartDate),
    currentPolicyStartDate: current.policyStartDate,
  };
};

// POST /leave-policy/backfill/apply { policyStartDate }
// Saves the start date (audited) and credits 1 EL per month from
// max(start date, joining date). Credits already in the ledger are kept;
// moving the start date later does not remove any.
export const applyBackfill = async (body = {}, user) => {
  const policyStartDate = validatePolicyStartDate(body.policyStartDate, todayStr());
  const plan = await planMonthlyCreditsFor({ policyStartDate });
  if (!plan.leaveType) throw httpError(409, "There is no active leave type with monthly accrual.");

  await inTransaction(async (session) => {
    const before = await getPolicySetting(session);
    if (before.policyStartDate === policyStartDate) return;
    await LeavePolicySetting.updateOne(
      { key: "default" },
      { $set: { policyStartDate, updatedBy: user._id }, $setOnInsert: { key: "default" } },
      { upsert: true, session }
    );
    await LeaveAudit.create(
      [{ action: "policy_start_set", performedBy: user._id, details: { from: before.policyStartDate || null, to: policyStartDate } }],
      { session }
    );
  });

  const { credits, failed } = await applyPlans(plan.plans, plan.leaveType, user._id);
  await LeaveAudit.create({
    action: "backfill_applied",
    performedBy: user._id,
    leaveType: plan.leaveType.code,
    details: { policyStartDate, employees: plan.plans.length, credits, failed },
  });
  return { ...backfillView(plan, policyStartDate), applied: credits, failed };
};

// --------------------------------------------------
// Comp-off (CL) credit job
// --------------------------------------------------

export const COMP_OFF_LOOKBACK_DAYS = 60;

// Credits CL for days worked on a weekly off or holiday once the day is
// final; tops up a day that was raised later (e.g. Full-day approval).
// Idempotent per attendance and worth. `since`: oldest date to look at.
export const runCompOffCreditJob = async ({ today = todayStr(), since = null, dryRun = false } = {}) => {
  const types = await getLeaveTypes();
  const leaveType = [...types.values()].find((type) => type.isActive !== false && type.accrual?.kind === "comp_off");
  if (!leaveType) return { today, skipped: "No active comp-off leave type.", credits: 0 };
  const from = since || addDays(today, -COMP_OFF_LOOKBACK_DAYS);

  const records = await Attendance.find({
    flags: "worked_on_off_day",
    offDayReason: { $in: COMP_OFF_REASONS },
    checkOutAt: { $ne: null },
    date: { $gte: from, $lt: today },
  })
    .select("employee date checkOutAt flags offDayReason status shiftSnapshot.isNightShift")
    .lean();
  if (!records.length) return { today, since: from, credits: 0, days: 0, lowered: [] };

  const [credited, employees] = await Promise.all([
    LeaveTransaction.aggregate([
      { $match: { attendance: { $in: records.map((record) => record._id) }, type: "COMP_OFF_CREDIT" } },
      { $group: { _id: "$attendance", days: { $sum: "$days" } } },
    ]),
    Employee.find({ _id: { $in: [...new Set(records.map((record) => String(record.employee)))] } })
      .select("employmentStatus employeeId personal.firstName personal.lastName")
      .lean(),
  ]);
  const employeesById = new Map(employees.map((employee) => [String(employee._id), employee]));
  const { credits, lowered } = planCompOffBatch({
    records,
    creditedByAttendance: new Map(credited.map((row) => [String(row._id), roundDays(row.days)])),
    employeesById,
    leaveType,
    today,
  });
  const loweredView = lowered.map(({ record, worth, credited: was }) => ({ attendance: record._id, employee: record.employee, date: record.date, worth, credited: was }));
  if (dryRun) {
    return { today, since: from, dryRun: true, credits: credits.length, days: roundDays(credits.reduce((sum, item) => sum + item.credit, 0)), lowered: loweredView };
  }

  let posted = 0;
  let days = 0;
  const failed = [];
  for (const { record, worth } of credits) {
    try {
      const credit = await inTransaction(async (session) => {
        await lockLedger(record.employee, session);
        const [row] = await LeaveTransaction.aggregate([
          { $match: { attendance: record._id, type: "COMP_OFF_CREDIT" } },
          { $group: { _id: null, days: { $sum: "$days" } } },
        ]).session(session);
        const amount = roundDays(worth - (row?.days || 0));
        if (amount <= 0) return 0;
        const balance = await getBalance(record.employee, leaveType.code, session);
        await postEntries(
          [
            creditEntry({
              employee: record.employee,
              code: leaveType.code,
              days: amount,
              balance,
              type: "COMP_OFF_CREDIT",
              attendance: record._id,
              idempotencyKey: compOffCreditKey(record._id, worth),
              description: `${leaveType.name} for working on ${record.offDayReason === "holiday" ? "a holiday" : "a weekly off"} (${record.date}, ${record.status === "Half Day" ? "half day" : "full day"}).`,
            }),
          ],
          session
        );
        return amount;
      });
      if (credit > 0) {
        posted += 1;
        days = roundDays(days + credit);
      }
    } catch (error) {
      logger.error(`Comp-off credit for attendance ${record._id} failed`, { error: error });
      failed.push(String(record._id));
    }
  }
  // Days now worth less than credited: never debited; HR is told once.
  const notified = await notifyCompOffMismatches(loweredView, employeesById);
  return { today, since: from, credits: posted, days, lowered: loweredView, notified, failed };
};

// --------------------------------------------------
// Balance views
// --------------------------------------------------

const ledgerView = (entry) => ({
  _id: entry._id,
  createdAt: entry.createdAt,
  leaveType: entry.leaveType || "EL",
  type: entry.type,
  direction: entry.direction,
  days: entry.days,
  balanceChange: entry.balanceChange,
  balanceAfter: entry.balanceAfter,
  month: entry.month,
  description: entry.description,
  leaveRequest: entry.leaveRequest
    ? { _id: entry.leaveRequest._id, startDate: dateKeyOf(entry.leaveRequest.startDate), endDate: dateKeyOf(entry.leaveRequest.endDate), leaveType: typeCodeOf(entry.leaveRequest.leaveType) }
    : null,
  createdBy: entry.createdBy ? { _id: entry.createdBy._id, name: entry.createdBy.name } : null,
});

const typeView = (type) => ({
  code: type.code,
  name: type.name,
  description: type.description,
  paid: type.paid,
  isActive: type.isActive !== false,
  accrual: type.accrual,
});

// Leave types with a balance: paid ones (unpaid types are always LOP).
const balanceList = (types, balances) =>
  [...types.values()]
    .filter((type) => type.paid && (type.isActive !== false || balances.get(type.code)))
    .map((type) => ({ code: type.code, name: type.name, balance: roundDays(balances.get(type.code) || 0) }));

export const getLedger = async (employeeId, { leaveType = null, limit = 200 } = {}) => {
  if (!isId(employeeId)) throw httpError(400, "Invalid employee.");
  const filter = { employee: employeeId };
  if (leaveType) filter.leaveType = String(leaveType).toUpperCase() === "EL" ? { $in: ["EL", null] } : String(leaveType).toUpperCase();
  const entries = await LeaveTransaction.find(filter)
    .sort({ createdAt: -1, _id: -1 })
    .limit(Math.min(Math.max(Number(limit) || 200, 1), 500))
    .populate("leaveRequest", "startDate endDate leaveType")
    .populate("createdBy", "name")
    .lean();
  return entries.map(ledgerView);
};

// GET /leave-balances/me
export const getMyBalances = async (employee, query = {}) => {
  const types = await getLeaveTypes();
  const balances = (await getBalances([employee._id])).get(String(employee._id)) || new Map();
  return {
    types: [...types.values()].filter((type) => type.isActive !== false).map(typeView),
    balances: balanceList(types, balances),
    ledger: await getLedger(employee._id, query),
  };
};

// Employees whose balances may be seen: leave.org.read everyone (null);
// otherwise direct and indirect reports.
export const balanceScope = async (permissions = [], employee, subordinatesOf = getSubordinateIds) => {
  if (permissions.includes("leave.org.read")) return null;
  if (!employee) throw httpError(403, "Employee profile not found. Please contact HR.");
  return (await subordinatesOf(employee._id)).map(String);
};

// GET /leave-balances (manager: team; HR: everyone)
export const listBalances = async (permissions = [], employee, query = {}) => {
  const scope = await balanceScope(permissions, employee);
  const filter = { employmentStatus: { $in: ["active", "probation"] } };
  if (scope) filter._id = { $in: scope };
  if (query.employeeId) {
    if (!isId(query.employeeId)) throw httpError(400, "Invalid employee.");
    if (scope && !scope.includes(String(query.employeeId))) throw httpError(403, "You can't view this employee's balances.");
    filter._id = query.employeeId;
  }
  const employees = await Employee.find(filter).select(EMPLOYEE_FIELDS).populate("user", "name").sort({ employeeId: 1 }).limit(1000).lean();
  const [types, balances] = await Promise.all([getLeaveTypes(), getBalances(employees.map((item) => item._id))]);
  return {
    types: [...types.values()].filter((type) => type.paid && type.isActive !== false).map(typeView),
    canAdjust: permissions.includes("leave.balance.adjust"),
    rows: employees.map((item) => ({
      employee: employeeView(item),
      balances: balanceList(types, balances.get(String(item._id)) || new Map()),
    })),
  };
};

// GET /leave-balances/:employeeId/ledger (scope as above)
export const getEmployeeLedger = async (permissions = [], employee, employeeId, query = {}) => {
  if (!isId(employeeId)) throw httpError(400, "Invalid employee.");
  const scope = await balanceScope(permissions, employee);
  if (scope && !scope.includes(String(employeeId))) throw httpError(403, "You can't view this employee's balances.");
  const target = await Employee.findById(employeeId).select(EMPLOYEE_FIELDS).populate("user", "name").lean();
  if (!target) throw httpError(404, "Employee not found.");
  const types = await getLeaveTypes();
  const balances = (await getBalances([employeeId])).get(String(employeeId)) || new Map();
  return { employee: employeeView(target), balances: balanceList(types, balances), ledger: await getLedger(employeeId, query) };
};

// POST /leave-balances/:employeeId/adjust { leaveType, days, reason } (HR)
export const adjustBalance = async (employeeId, body, user) => {
  if (!isId(employeeId)) throw httpError(400, "Invalid employee.");
  if (!(await Employee.exists({ _id: employeeId }))) throw httpError(404, "Employee not found.");
  return inTransaction(async (session) => {
    await lockLedger(employeeId, session);
    const types = await getLeaveTypes(session);
    const code = typeof body?.leaveType === "string" ? body.leaveType.trim().toUpperCase() : "";
    const balance = types.has(code) ? await getBalance(employeeId, code, session) : 0;
    const { days, reason } = validateAdjustment(body, { types, currentBalance: balance });
    const [entry] = await postEntries(
      [
        creditEntry({
          employee: employeeId,
          code,
          days,
          balance,
          type: "ADJUSTMENT",
          idempotencyKey: `adjustment:${new mongoose.Types.ObjectId()}`,
          description: `HR adjustment: ${reason}`,
          createdBy: user._id,
        }),
      ],
      session
    );
    await LeaveAudit.create(
      [{ action: "balance_adjusted", performedBy: user._id, employee: employeeId, leaveType: code, reason, details: { days, balanceBefore: entry.balanceBefore, balanceAfter: entry.balanceAfter, transaction: entry._id } }],
      { session }
    );
    return { leaveType: code, days, balanceBefore: entry.balanceBefore, balanceAfter: entry.balanceAfter };
  });
};

// --------------------------------------------------
// Re-evaluating approved leave recorded as unpaid
// --------------------------------------------------

// Paid leave type names a request may have: codes and the older names.
const paidTypeValues = (types) => {
  const codes = [...types.values()].filter((type) => type.paid).map((type) => type.code);
  return [...codes, ...Object.entries(LEGACY_LEAVE_TYPES).filter(([, code]) => codes.includes(code)).map(([name]) => name)];
};

const candidateFilter = (types, employeeIds = null) => ({
  status: "Approved",
  allocationStatus: "Allocated",
  unpaidDays: { $gt: 0 },
  leaveType: { $in: paidTypeValues(types) },
  ...(employeeIds ? { employee: { $in: employeeIds } } : {}),
});

// GET /leave-policy/reevaluation (HR): what would change, nothing written.
export const previewReevaluation = async () => {
  const types = await getLeaveTypes();
  const leaves = await LeaveRequest.find(candidateFilter(types)).select("employee leaveType startDate endDate requestedDays paidDays unpaidDays").lean();
  const employeeIds = [...new Set(leaves.map((leave) => String(leave.employee)))];
  const [balances, employees] = await Promise.all([
    getBalances(employeeIds),
    Employee.find({ _id: { $in: employeeIds } }).select(EMPLOYEE_FIELDS).populate("user", "name").lean(),
  ]);
  const byId = new Map(employees.map((employee) => [String(employee._id), employee]));
  const changes = employeeIds.flatMap((id) =>
    planReevaluation({ leaves: leaves.filter((leave) => String(leave.employee) === id), balances: balances.get(id) || new Map(), types })
  );
  return {
    candidates: leaves.length,
    changes: changes.map((change) => ({ ...change, employee: employeeView(byId.get(String(change.employee))) })),
    days: roundDays(changes.reduce((sum, change) => sum + change.after.paidDays - change.before.paidDays, 0)),
  };
};

// POST /leave-policy/reevaluation/apply { leaveIds } (HR)
// Applies the confirmed changes still in the plan, one employee per
// transaction: the allocation is reversed and made again against the
// current balance (working days as recorded). Audited per request.
export const applyReevaluation = async (body = {}, user) => {
  const confirmed = new Set((Array.isArray(body.leaveIds) ? body.leaveIds : []).filter(isId).map(String));
  if (!confirmed.size) throw httpError(400, "Confirm the changes to apply (preview first).");
  const types = await getLeaveTypes();
  const leaves = await LeaveRequest.find({ ...candidateFilter(types), _id: { $in: [...confirmed] } }).select("employee").lean();
  const employeeIds = [...new Set(leaves.map((leave) => String(leave.employee)))];

  const applied = [];
  const failed = [];
  for (const employeeId of employeeIds) {
    try {
      const done = await inTransaction(async (session) => {
        await lockLedger(employeeId, session);
        const candidates = await LeaveRequest.find(candidateFilter(types, [employeeId])).session(session);
        const balances = (await getBalances([employeeId], session)).get(employeeId) || new Map();
        const plan = planReevaluation({ leaves: candidates.map((leave) => leave.toObject()), balances, types }).filter((change) => confirmed.has(String(change.leaveId)));
        const results = [];
        for (const change of plan) {
          const leave = candidates.find((item) => String(item._id) === String(change.leaveId));
          const before = { paidDays: roundDays(leave.paidDays), unpaidDays: roundDays(leave.unpaidDays) };
          await reverseAllocation(leave, { userId: user._id, session, description: "Re-evaluated by HR: LOP days paid from the balance." });
          await allocateRequest(leave, { requestedDays: leave.requestedDays, types, userId: user._id, session, description: "Re-evaluated by HR." });
          await leave.save({ session });
          await recordLockedChange({ employee: leave.employee, dates: leaveDates(leave), source: "leave_reevaluation", sourceId: leave._id, reason: "LOP days paid from the leave balance", by: user._id }, session);
          const after = { paidDays: roundDays(leave.paidDays), unpaidDays: roundDays(leave.unpaidDays) };
          await LeaveAudit.create(
            [{ action: "leave_reevaluated", performedBy: user._id, employee: employeeId, leaveType: typeCodeOf(leave.leaveType), leaveRequest: leave._id, details: { before, after } }],
            { session }
          );
          results.push({ leaveId: leave._id, before, after });
        }
        return results;
      });
      applied.push(...done);
    } catch (error) {
      logger.error(`Re-evaluation for employee ${employeeId} failed`, { error: error });
      failed.push(employeeId);
    }
  }
  return {
    applied,
    skipped: [...confirmed].filter((id) => !applied.some((item) => String(item.leaveId) === id)),
    failed,
  };
};

// --------------------------------------------------
// LOP feed (for payroll)
// --------------------------------------------------

// GET /leave-policy/lop?month=YYYY-MM[&employeeId=] (HR)
// Per employee: LOP days from unpaid leave and Absent days in the month.
export const lopFeed = async (query = {}) => {
  const month = query.month || todayStr().slice(0, 7);
  if (!isValidMonth(month)) throw httpError(400, "Month must be YYYY-MM.");
  const { start, end } = monthBounds(month);
  const filter = {
    joiningDate: { $lte: new Date(`${end}T23:59:59.999+05:30`) },
    $or: [{ employmentStatus: { $in: ["active", "probation"] } }, { "employment.lastWorkingDate": { $gte: start } }],
  };
  if (query.employeeId) {
    if (!isId(query.employeeId)) throw httpError(400, "Invalid employee.");
    filter._id = query.employeeId;
  }
  const employees = await Employee.find(filter).select(`${EMPLOYEE_FIELDS} company locationId`).populate("user", "name").sort({ employeeId: 1 }).lean();
  const today = todayStr();
  const lop = await lopRowsFor(employees, month, { today });
  return {
    month,
    today,
    rows: employees.map((employee) => ({ employee: employeeView(employee), ...lop.get(String(employee._id)) })),
  };
};

// LOP for a list of employees and a month: Map(employeeId -> lopForMonth).
// employees need joiningDate, employment.lastWorkingDate, company and
// locationId (for their work calendars). Used by the feed and by payroll.
export const lopRowsFor = async (employees, month, { today = todayStr() } = {}) => {
  const out = new Map();
  if (!employees.length) return out;
  const { start, end } = monthBounds(month);
  const ids = employees.map((employee) => employee._id);
  const [calendars, leaves, records] = await Promise.all([
    loadEmployeeCalendars(employees, { from: start, to: end }),
    LeaveRequest.find({
      employee: { $in: ids },
      status: "Approved",
      startDate: { $lte: new Date(`${end}T23:59:59.999+05:30`) },
      endDate: { $gte: new Date(`${start}T00:00:00+05:30`) },
    })
      .select("employee leaveType startDate endDate dayType halfDaySession paidDays unpaidDays")
      .lean(),
    Attendance.find({ employee: { $in: ids }, date: { $gte: start, $lte: end } }).select("employee date status").lean(),
  ]);
  const group = (items) => {
    const map = new Map();
    for (const item of items) {
      const key = String(item.employee);
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(item);
    }
    return map;
  };
  const leavesBy = group(leaves);
  const recordsBy = group(records);
  for (const employee of employees) {
    const id = String(employee._id);
    out.set(
      id,
      lopForMonth({
        month,
        today,
        joiningDate: employee.joiningDate,
        lastWorkingDate: employee.employment?.lastWorkingDate || null,
        calendar: calendars.get(id),
        leaves: leavesBy.get(id) || [],
        records: recordsBy.get(id) || [],
      })
    );
  }
  return out;
};


// GET /leave-policy/audit (HR)
export const listLeaveAudit = async (query = {}) => {
  const filter = {};
  if (query.employeeId) {
    if (!isId(query.employeeId)) throw httpError(400, "Invalid employee.");
    filter.employee = query.employeeId;
  }
  return LeaveAudit.find(filter)
    .sort({ performedAt: -1 })
    .limit(200)
    .populate("performedBy", "name")
    .populate({ path: "employee", select: "employeeId personal.firstName personal.lastName" })
    .lean();
};
