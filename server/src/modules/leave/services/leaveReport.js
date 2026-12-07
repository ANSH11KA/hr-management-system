// Leave report: approved leave taken in a date range, per employee and
// leave type, with totals per type and per department, and a CSV export.
//
// Days count like the leave itself: working days only (each employee's
// weekly offs and holidays are skipped), a half day is 0.5, and two halves
// of the same type on one date make a full day. Only the part of a request
// inside the range counts. Paid / unpaid follows the leave type
// (LeaveType.paid); the per-request LOP split for payroll is the LOP feed
// (GET /leave-policy/lop).
//
// The pure part (leaveDaysByType, summarizeLeaveRows, leaveReportCsv) is
// tested in test/leaveReport.test.js.

import Employee from "../../employees/models/Employee.js";
import LeaveRequest from "../models/LeaveRequest.js";
import { leaveDaysByDate } from "../../attendance/services/attendanceDays.js";
import { loadEmployeeCalendars } from "../../attendance/services/workCalendar.js";
import { addDays, monthBounds } from "../../../shared/utils/rules.js";
import { isValidDateStr, todayStr } from "../../../shared/utils/time.js";
import { toCsv } from "../../../shared/utils/csv.js";
import { balanceScope } from "./leavePolicyService.js";
import { getLeaveTypes } from "./leaveTypeService.js";
import { typeCodeOf } from "./leaveTypeRules.js";

const httpError = (statusCode, message) => Object.assign(new Error(message), { statusCode });

// Longest range one report covers.
export const MAX_REPORT_DAYS = 366;

const round = (value) => Math.round(value * 100) / 100;

// Approved leave of one employee in [from, to] by leave type code:
// Map(code -> days). Pure.
//   leaves: their approved LeaveRequests (startDate, endDate, dayType,
//     halfDaySession, leaveType)
//   calendar: their work calendar (only working days count)
export const leaveDaysByType = ({ leaves = [], from, to, calendar }) => {
  const byCode = new Map();
  for (const leave of leaves) {
    const code = typeCodeOf(leave.leaveType);
    if (!byCode.has(code)) byCode.set(code, []);
    byCode.get(code).push(leave);
  }

  const days = new Map();
  for (const [code, list] of byCode) {
    let total = 0;
    for (const [date, day] of leaveDaysByDate(list, from, to)) {
      if (calendar.isWorkingDay(date)) total += day.dayType === "HalfDay" ? 0.5 : 1;
    }
    if (total > 0) days.set(code, round(total));
  }
  return days;
};

// Rows and totals from per-employee figures. Pure.
//   entries: [{ employee: { _id, employeeId, name, department }, days: Map, pending }]
//   types: Map(code -> { code, name, paid }) (LeaveType merged with defaults)
// Codes in the data that aren't in `types` (deleted types) are kept, as unpaid.
export const summarizeLeaveRows = (entries, types) => {
  const codes = [...types.keys()];
  for (const entry of entries) for (const code of entry.days.keys()) if (!codes.includes(code)) codes.push(code);
  const paidOf = (code) => types.get(code)?.paid === true;

  const zero = () => Object.fromEntries(codes.map((code) => [code, 0]));
  const byType = zero();
  const departments = new Map();

  const rows = entries.map((entry) => {
    const row = { employee: entry.employee, byType: zero(), total: 0, paid: 0, unpaid: 0, pending: entry.pending || 0 };
    for (const [code, days] of entry.days) {
      row.byType[code] = days;
      row.total += days;
      if (paidOf(code)) row.paid += days;
      else row.unpaid += days;
      byType[code] += days;
    }
    row.total = round(row.total);
    row.paid = round(row.paid);
    row.unpaid = round(row.unpaid);

    const name = entry.employee.department || "No department";
    if (!departments.has(name)) departments.set(name, { department: name, employees: 0, byType: zero(), total: 0 });
    const department = departments.get(name);
    department.employees += 1;
    for (const code of codes) department.byType[code] = round(department.byType[code] + row.byType[code]);
    department.total = round(department.total + row.total);
    return row;
  });

  for (const code of codes) byType[code] = round(byType[code]);
  const total = round(rows.reduce((sum, row) => sum + row.total, 0));
  return {
    types: codes.map((code) => ({ code, name: types.get(code)?.name || code, paid: paidOf(code) })),
    rows,
    totals: {
      byType,
      total,
      paid: round(rows.reduce((sum, row) => sum + row.paid, 0)),
      unpaid: round(rows.reduce((sum, row) => sum + row.unpaid, 0)),
      pending: rows.reduce((sum, row) => sum + row.pending, 0),
    },
    byDepartment: [...departments.values()].sort((a, b) => a.department.localeCompare(b.department)),
  };
};

// The range from the query: ?month=YYYY-MM, or ?from=&to= (YYYY-MM-DD).
export const reportRange = (query = {}) => {
  if (query.month !== undefined) {
    if (typeof query.month !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(query.month)) {
      throw httpError(400, "Month must be in YYYY-MM format.");
    }
    const { start, end } = monthBounds(query.month);
    return { from: start, to: end };
  }
  const { from, to } = query;
  if (!isValidDateStr(from) || !isValidDateStr(to)) throw httpError(400, "Give the range as from and to dates (YYYY-MM-DD).");
  if (to < from) throw httpError(400, "The end date can't be before the start date.");
  if (addDays(from, MAX_REPORT_DAYS - 1) < to) throw httpError(400, `A report covers at most ${MAX_REPORT_DAYS} days.`);
  return { from, to };
};

const nameOf = (employee) =>
  [employee.personal?.firstName, employee.personal?.middleName, employee.personal?.lastName].filter(Boolean).join(" ") ||
  employee.user?.name ||
  "Employee";

// GET /leave-reports/summary?month= | from=&to= &department=&leaveType=
// Scope as for leave balances: everyone (leave.org.read) or the user's
// direct and indirect reports. Lists employees with approved leave or a
// pending request in the range.
export const buildLeaveReport = async (query = {}, { permissions = [], employee = null } = {}) => {
  const { from, to } = reportRange(query);
  const scope = await balanceScope(permissions, employee);
  const types = await getLeaveTypes();
  const leaveType = typeof query.leaveType === "string" && query.leaveType ? query.leaveType.toUpperCase() : null;
  if (leaveType && !types.has(leaveType)) throw httpError(400, "Unknown leave type.");

  const overlap = {
    startDate: { $lte: new Date(`${to}T23:59:59.999+05:30`) },
    endDate: { $gte: new Date(`${from}T00:00:00+05:30`) },
  };
  const filter = { ...overlap, status: { $in: ["Approved", "Pending"] } };
  if (scope) filter.employee = { $in: scope };

  const leaves = await LeaveRequest.find(filter).select("employee leaveType startDate endDate dayType halfDaySession status").lean();
  const wanted = leaveType ? leaves.filter((leave) => typeCodeOf(leave.leaveType) === leaveType) : leaves;

  const employeeFilter = { _id: { $in: [...new Set(wanted.map((leave) => String(leave.employee)))] } };
  if (query.department) {
    if (typeof query.department !== "string") throw httpError(400, "Invalid department.");
    employeeFilter.department = query.department;
  }
  const employees = await Employee.find(employeeFilter)
    .select("employeeId department personal.firstName personal.middleName personal.lastName user company locationId")
    .populate("user", "name")
    .sort({ employeeId: 1 })
    .lean();
  const calendars = await loadEmployeeCalendars(employees, { from, to });

  const byEmployee = new Map();
  for (const leave of wanted) {
    const key = String(leave.employee);
    if (!byEmployee.has(key)) byEmployee.set(key, []);
    byEmployee.get(key).push(leave);
  }

  const entries = employees.map((item) => {
    const own = byEmployee.get(String(item._id)) || [];
    return {
      employee: { _id: item._id, employeeId: item.employeeId || "", name: nameOf(item), department: item.department || "" },
      days: leaveDaysByType({
        leaves: own.filter((leave) => leave.status === "Approved"),
        from,
        to,
        calendar: calendars.get(String(item._id)),
      }),
      pending: own.filter((leave) => leave.status === "Pending").length,
    };
  });

  const shownTypes = leaveType ? new Map([[leaveType, types.get(leaveType)]]) : types;
  return { from, to, today: todayStr(), ...summarizeLeaveRows(entries, shownTypes) };
};

// The report as CSV: one row per employee, then a total row. Pure.
export const leaveReportCsv = (report) => {
  const headers = ["Employee ID", "Name", "Department", ...report.types.map((type) => `${type.name} (${type.code})`), "Total", "Paid", "Unpaid", "Pending requests"];
  const rows = report.rows.map((row) => [
    row.employee.employeeId,
    row.employee.name,
    row.employee.department,
    ...report.types.map((type) => row.byType[type.code] || 0),
    row.total,
    row.paid,
    row.unpaid,
    row.pending,
  ]);
  rows.push([
    "",
    "Total",
    "",
    ...report.types.map((type) => report.totals.byType[type.code] || 0),
    report.totals.total,
    report.totals.paid,
    report.totals.unpaid,
    report.totals.pending,
  ]);
  return toCsv(headers, rows);
};
