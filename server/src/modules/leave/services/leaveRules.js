// Leave policy rules (docs/LEAVE_POLICY.md). Pure: no database access.
// leaveService, leaveBalanceService, leaveCreditJobs and the LOP feed use
// these; test/leavePolicy.test.js covers them.

import { addDays, monthBounds } from "../../../shared/utils/rules.js";
import { isValidDateStr, todayStr } from "../../../shared/utils/time.js";
import { LEGACY_LEDGER_TYPE, typeCodeOf } from "./leaveTypeRules.js";

const httpError = (statusCode, message, fields) =>
  Object.assign(new Error(message), { statusCode, ...(fields ? { fields } : {}) });

// Leave days are whole or half days; keep sums free of float noise.
export const roundDays = (value) => Math.round(Number(value || 0) * 100) / 100;

// Business date (IST) of a Date or "YYYY-MM-DD".
export const dateKeyOf = (value) => {
  if (!value) return null;
  if (typeof value === "string" && isValidDateStr(value.slice(0, 10))) return value.slice(0, 10);
  return todayStr(new Date(value));
};

export const monthOf = (date) => String(date).slice(0, 7);

export const nextMonth = (month) => {
  const [year, m] = month.split("-").map(Number);
  return m === 12 ? `${year + 1}-01` : `${year}-${String(m + 1).padStart(2, "0")}`;
};

export const isValidMonth = (value) => typeof value === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(value);

// Months from `from` to `to`, both "YYYY-MM" and inclusive.
export const monthsBetween = (from, to) => {
  const months = [];
  for (let month = from; month <= to; month = nextMonth(month)) months.push(month);
  return months;
};

// --------------------------------------------------
// Allocation: paid days from the balance, the rest LOP
// --------------------------------------------------

// leaveType: { paid, allowNegative }. An unpaid type is all LOP. A paid
// type uses the balance; requested paid days beyond it become LOP days
// (unless the type allows a negative balance).
export const allocateDays = ({ leaveType, requestedDays, balance = 0 }) => {
  const requested = roundDays(requestedDays);
  if (!leaveType?.paid) return { paidDays: 0, lopDays: requested };
  const available = leaveType.allowNegative ? requested : Math.max(roundDays(balance), 0);
  const paidDays = roundDays(Math.min(available, requested));
  return { paidDays, lopDays: roundDays(requested - paidDays) };
};

// Key of the ledger entries for a request's allocation. Version 0 keeps the
// format used before versions existed.
export const allocationKey = (leaveId, version = 0) =>
  Number(version || 0) === 0 ? `leave:${leaveId}` : `leave:${leaveId}:allocation:${Number(version)}`;

// --------------------------------------------------
// Balances from the ledger
// --------------------------------------------------

// entries: LeaveTransaction-like { leaveType, balanceChange }. Entries made
// before leave types existed (no leaveType) belong to EL.
// Returns Map(code -> balance).
export const balancesFromLedger = (entries = []) => {
  const balances = new Map();
  for (const entry of entries) {
    const code = entry.leaveType ? String(entry.leaveType) : LEGACY_LEDGER_TYPE;
    balances.set(code, roundDays((balances.get(code) || 0) + Number(entry.balanceChange || 0)));
  }
  return balances;
};

// --------------------------------------------------
// Monthly EL credit and backfill
// --------------------------------------------------

// First month an employee gets EL: the joining month when they join on or
// before the cutoff day (15th), else the next month.
export const firstCreditMonth = (joiningDate, cutoffDay = 15) => {
  const date = dateKeyOf(joiningDate);
  const day = Number(date.slice(8, 10));
  return day <= cutoffDay ? monthOf(date) : nextMonth(monthOf(date));
};

// Months still to credit for one employee.
//   policyStartDate  HR's start date; nothing is credited before its month
//   today            months up to today's (the 1st has passed), and only
//                    once the employee has joined
//   creditedMonths   months already in the ledger (idempotency)
// Each credit is due on the 1st, so the joining-month credit for an early
// joiner is given on joining (the day the job next runs).
export const planMonthlyCredits = ({ joiningDate, policyStartDate, today, creditedMonths = new Set(), cutoffDay = 15 }) => {
  if (!policyStartDate || !joiningDate) return [];
  const joining = dateKeyOf(joiningDate);
  if (joining > today) return [];
  const startMonth = monthOf(policyStartDate);
  const joinMonth = firstCreditMonth(joining, cutoffDay);
  const first = joinMonth > startMonth ? joinMonth : startMonth;
  const last = monthOf(today);
  if (first > last) return [];
  return monthsBetween(first, last).filter((month) => !creditedMonths.has(month));
};

export const monthlyCreditKey = (employeeId, code, month) => `accrual:${code}:${employeeId}:${month}`;

// Employment statuses that accrue leave. Probation is included by policy;
// a type can exclude it (includeProbation false).
export const accruesLeave = (employee, leaveType) =>
  employee?.employmentStatus === "active" ||
  (employee?.employmentStatus === "probation" && leaveType?.includeProbation !== false);

// --------------------------------------------------
// Comp-off (CL)
// --------------------------------------------------

// Comp-off is earned only for a weekly off or a holiday (not for working
// on a day of approved leave).
export const COMP_OFF_REASONS = Object.freeze(["weekly_off", "holiday"]);

// Whether a day's attendance is final: the day is over (a night shift
// gets one more day) and the employee checked out.
export const isDayFinal = (record, today) => {
  if (!record?.checkOutAt || !record?.date) return false;
  const lastOpen = record.shiftSnapshot?.isNightShift ? addDays(today, -1) : today;
  return record.date < lastOpen;
};

// What a day worked on an off day is worth in comp-off: Half day 0.5,
// Full day 1 (from the leave type), else 0.
export const compOffWorth = (record, leaveType) => {
  if (!record?.flags?.includes("worked_on_off_day")) return 0;
  if (!COMP_OFF_REASONS.includes(record.offDayReason)) return 0;
  const accrual = leaveType?.accrual || {};
  if (record.status === "Present" || record.status === "Late") return roundDays(accrual.fullDayWorth ?? 1);
  if (record.status === "Half Day") return roundDays(accrual.halfDayWorth ?? 0.5);
  return 0;
};

// What to credit for a final day, given what was already credited for it.
// A correction that lowers the worth is reported, never debited
// automatically (the days may already be used).
export const planCompOffCredit = ({ record, leaveType, today, alreadyCredited = 0 }) => {
  if (!isDayFinal(record, today)) return { worth: 0, credit: 0, lowered: false, final: false };
  const worth = compOffWorth(record, leaveType);
  const credited = roundDays(alreadyCredited);
  return {
    worth,
    credit: worth > credited ? roundDays(worth - credited) : 0,
    lowered: worth < credited,
    final: true,
  };
};

export const compOffCreditKey = (attendanceId, worth) => `comp-off:${attendanceId}:${worth}`;

// --------------------------------------------------
// Cancelling
// --------------------------------------------------

// Pending requests can always be cancelled; approved ones only before they
// start (start date after today, IST).
export const assertCanCancel = (leave, today) => {
  if (leave.status === "Pending") return;
  if (leave.status === "Approved") {
    if (dateKeyOf(leave.startDate) > today) return;
    throw httpError(409, "This leave has already started, so it can't be cancelled. Ask HR to override it.");
  }
  throw httpError(409, "Only pending or approved leave that hasn't started can be cancelled.");
};

// --------------------------------------------------
// Which days of a leave are paid and which are LOP
// --------------------------------------------------

// Working days of a request with the days each counts for (1, or 0.5 for a
// half day). Weekly offs and holidays don't count (no sandwich rule).
export const leaveWorkingDays = (calendar, leave) => {
  const start = dateKeyOf(leave.startDate);
  const end = dateKeyOf(leave.endDate);
  const days = [];
  if (leave.dayType === "HalfDay") {
    if (calendar.isWorkingDay(start)) days.push({ date: start, days: 0.5 });
    return days;
  }
  for (let date = start; date <= end; date = addDays(date, 1)) {
    if (calendar.isWorkingDay(date)) days.push({ date, days: 1 });
  }
  return days;
};

// Paid days are the earliest working days of the request; the rest is LOP.
export const leaveDayBreakdown = (calendar, leave) => {
  let paidLeft = roundDays(leave.paidDays);
  return leaveWorkingDays(calendar, leave).map(({ date, days }) => {
    const paid = roundDays(Math.min(days, paidLeft));
    paidLeft = roundDays(paidLeft - paid);
    return { date, days, paid, lop: roundDays(days - paid) };
  });
};

// --------------------------------------------------
// LOP feed (for payroll)
// --------------------------------------------------

// LOP for one employee and month.
//   leaves   approved leave requests overlapping the month (paidDays set)
//   records  attendance records of the month
//   calendar the employee's work calendar
//   today    absences count only for days that are over
// LOP = the LOP part of approved leave + Absent working days not covered by
// leave (a half-day leave covers half) + the missing half of a Half day
// not covered by leave (0.5). A day is never counted twice: leave covers
// first (its own paid / LOP split is in the leave part). Lates never count.
// lastWorkingDate (employment.lastWorkingDate): no absences after it.
export const lopForMonth = ({ month, today, joiningDate = null, lastWorkingDate = null, calendar, leaves = [], records = [] }) => {
  const { start, end } = monthBounds(month);
  const from = joiningDate && dateKeyOf(joiningDate) > start ? dateKeyOf(joiningDate) : start;

  const leaveByDate = new Map();
  const leaveLop = [];
  for (const leave of leaves) {
    for (const day of leaveDayBreakdown(calendar, leave)) {
      if (day.date < start || day.date > end) continue;
      leaveByDate.set(day.date, Math.min(1, roundDays((leaveByDate.get(day.date) || 0) + day.days)));
      if (day.lop > 0) leaveLop.push({ date: day.date, days: day.lop, reason: "unpaid_leave", leaveType: typeCodeOf(leave.leaveType), leaveId: leave._id || null });
    }
  }

  const recordByDate = new Map(records.map((record) => [record.date, record]));
  const absences = [];
  const shortHalves = [];
  let halfDays = 0;
  const lastDay = [addDays(today, -1), end, dateKeyOf(lastWorkingDate)].filter(Boolean).sort()[0];
  for (let date = from; date <= lastDay; date = addDays(date, 1)) {
    if (!calendar.isWorkingDay(date)) continue;
    const record = recordByDate.get(date);
    const status = record?.status || "Absent";
    const covered = leaveByDate.get(date) || 0;
    if (status === "Half Day") {
      halfDays += 1;
      // Worked half; the other half is LOP unless leave covers it.
      const missing = roundDays(Math.max(0, 0.5 - covered));
      if (missing > 0) shortHalves.push({ date, days: missing, reason: "half_day" });
      continue;
    }
    if (status !== "Absent") continue;
    const uncovered = roundDays(1 - covered);
    if (uncovered > 0) absences.push({ date, days: uncovered, reason: "absent" });
  }

  // For the payslip: working days in employment this month, and the leave
  // taken on them (paid and LOP), whether or not the days are over yet.
  const employedTo = [end, dateKeyOf(lastWorkingDate)].filter(Boolean).sort()[0];
  let workingDays = 0;
  let leaveDays = 0;
  for (let date = from; date <= employedTo; date = addDays(date, 1)) {
    if (!calendar.isWorkingDay(date)) continue;
    workingDays += 1;
    leaveDays += leaveByDate.get(date) || 0;
  }

  const leaveLopDays = roundDays(leaveLop.reduce((sum, item) => sum + item.days, 0));
  const absentDays = roundDays(absences.reduce((sum, item) => sum + item.days, 0));
  const halfDayLopDays = roundDays(shortHalves.reduce((sum, item) => sum + item.days, 0));
  return {
    month,
    leaveLopDays,
    absentDays,
    halfDayLopDays,
    lopDays: roundDays(leaveLopDays + absentDays + halfDayLopDays),
    workingDays,
    leaveDays: roundDays(leaveDays),
    paidLeaveDays: roundDays(Math.max(0, leaveDays - leaveLopDays)),
    halfDays,
    days: [...leaveLop, ...absences, ...shortHalves].sort((a, b) => a.date.localeCompare(b.date)),
  };
};

// --------------------------------------------------
// Re-evaluating approved leave recorded as unpaid
// --------------------------------------------------

// leaves: one employee's approved, allocated requests (any order).
// balances: Map(code -> current balance). types: Map(code -> type).
// Earliest leave first, LOP days of paid types become paid while the
// balance lasts. Returns the changes; balances is not modified.
export const planReevaluation = ({ leaves = [], balances = new Map(), types = new Map() }) => {
  const left = new Map(balances);
  const changes = [];
  const ordered = [...leaves].sort(
    (a, b) => dateKeyOf(a.startDate).localeCompare(dateKeyOf(b.startDate)) || String(a._id).localeCompare(String(b._id))
  );
  for (const leave of ordered) {
    const code = typeCodeOf(leave.leaveType);
    const type = types.get(code);
    const unpaid = roundDays(leave.unpaidDays);
    if (!type?.paid || unpaid <= 0) continue;
    const available = Math.max(roundDays(left.get(code) || 0), 0);
    const extra = roundDays(Math.min(available, unpaid));
    if (extra <= 0) continue;
    left.set(code, roundDays(available - extra));
    changes.push({
      leaveId: leave._id,
      employee: leave.employee,
      leaveType: code,
      startDate: dateKeyOf(leave.startDate),
      endDate: dateKeyOf(leave.endDate),
      requestedDays: roundDays(leave.requestedDays),
      before: { paidDays: roundDays(leave.paidDays), unpaidDays: unpaid },
      after: { paidDays: roundDays(Number(leave.paidDays || 0) + extra), unpaidDays: roundDays(unpaid - extra) },
    });
  }
  return changes;
};

// --------------------------------------------------
// HR adjustments
// --------------------------------------------------

// body: { leaveType, days (signed, halves), reason }. Throws 400 with
// per-field messages. currentBalance: the type's balance now.
export const validateAdjustment = (body = {}, { types = new Map(), currentBalance = 0 } = {}) => {
  const errors = {};
  const code = typeof body.leaveType === "string" ? body.leaveType.trim().toUpperCase() : "";
  const type = types.get(code);
  if (!type) errors.leaveType = "Select a leave type.";
  else if (!type.paid) errors.leaveType = `${type.name} is unpaid and has no balance.`;

  const days = Number(body.days);
  if (body.days === "" || body.days === null || !Number.isFinite(days) || days === 0) {
    errors.days = "Enter the days to add (positive) or remove (negative).";
  } else if (Math.round(days * 2) / 2 !== days) errors.days = "Use whole or half days.";
  else if (Math.abs(days) > 365) errors.days = "At most 365 days at a time.";

  const reason = typeof body.reason === "string" ? body.reason.trim() : "";
  if (reason.length < 5) errors.reason = "Give a reason (at least 5 characters).";
  else if (reason.length > 500) errors.reason = "Reason must not exceed 500 characters.";

  if (!errors.leaveType && !errors.days && !type.allowNegative && roundDays(currentBalance + days) < 0) {
    errors.days = `The balance is ${roundDays(currentBalance)}; it can't go below zero.`;
  }

  if (Object.keys(errors).length) {
    const messages = Object.values(errors);
    throw httpError(400, messages.length === 1 ? messages[0] : `Please fix ${messages.length} fields.`, errors);
  }
  return { leaveType: code, days, reason };
};

// HR's policy start date: a past or present date. Pure.
export const validatePolicyStartDate = (value, today) => {
  const date = typeof value === "string" ? value.trim() : "";
  if (!isValidDateStr(date)) throw httpError(400, "Enter the policy start date as YYYY-MM-DD.", { policyStartDate: "Enter a valid date." });
  if (date > today) throw httpError(400, "The policy start date can't be in the future.", { policyStartDate: "Can't be in the future." });
  return date;
};

// --------------------------------------------------
// Batch planning for the credit jobs and the backfill
// --------------------------------------------------

// Monthly credits for many employees. Pure.
//   employees         [{ _id, joiningDate, employmentStatus, ... }]
//   creditedByEmployee Map(employeeId -> Set(months already credited))
// Returns [{ employee, months }] for employees with something to credit.
export const planMonthlyCreditBatch = ({ employees = [], creditedByEmployee = new Map(), leaveType, policyStartDate, today }) => {
  if (!leaveType || leaveType.isActive === false || leaveType.accrual?.kind !== "monthly" || !policyStartDate) return [];
  const plans = [];
  for (const employee of employees) {
    if (!accruesLeave(employee, leaveType)) continue;
    const months = planMonthlyCredits({
      joiningDate: employee.joiningDate,
      policyStartDate,
      today,
      creditedMonths: creditedByEmployee.get(String(employee._id)) || new Set(),
      cutoffDay: leaveType.accrual.joiningCutoffDay ?? 15,
    });
    if (months.length) plans.push({ employee, months, days: roundDays(months.length * Number(leaveType.accrual.monthlyDays || 0)) });
  }
  return plans;
};

// Comp-off credits for many attendance records. Pure.
//   records               Attendance records (worked_on_off_day)
//   creditedByAttendance  Map(attendanceId -> days already credited)
//   employeesById         Map(employeeId -> employee); records of unknown
//                         or non-accruing employees are skipped
// Returns { credits: [{ record, worth, credit }], lowered: [...] }.
export const planCompOffBatch = ({ records = [], creditedByAttendance = new Map(), employeesById = new Map(), leaveType, today }) => {
  const result = { credits: [], lowered: [] };
  if (!leaveType || leaveType.isActive === false || leaveType.accrual?.kind !== "comp_off") return result;
  for (const record of records) {
    const employee = employeesById.get(String(record.employee));
    if (!employee || !accruesLeave(employee, leaveType)) continue;
    const plan = planCompOffCredit({ record, leaveType, today, alreadyCredited: creditedByAttendance.get(String(record._id)) || 0 });
    if (plan.credit > 0) result.credits.push({ record, worth: plan.worth, credit: plan.credit });
    if (plan.lowered) result.lowered.push({ record, worth: plan.worth, credited: creditedByAttendance.get(String(record._id)) });
  }
  return result;
};
