// Weekly and monthly DAR reports: per employee, the days a DAR was due,
// how many were submitted (on time / late), missing, the review outcomes
// and the hours reported. A rate that can't be computed (no DAR was due)
// is null ("No data"), never 0.
//
// GET /reports/summary?week=YYYY-MM-DD (the Monday-Sunday week of that
// date) | month=YYYY-MM | from=&to= (at most MAX_STATUS_DAYS days)
// &department= &employee= &format=csv
// Scope: own (dar.own.read), team (dar.team.read), organisation
// (dar.org.read).

import Employee from "../../employees/models/Employee.js";
import { assertInScope, scopedEmployeeIds } from "../../employees/services/teamScope.js";
import { addDays, monthBounds } from "../../../shared/utils/rules.js";
import { dayOfWeek, isValidDateStr, todayStr } from "../../../shared/utils/time.js";
import { toCsv } from "../../../shared/utils/csv.js";
import { MAX_STATUS_DAYS, datesBetween, loadDayStatuses } from "./darStatusService.js";

const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const round2 = (n) => Math.round(n * 100) / 100;

export const darReportRange = (query = {}) => {
  if (query.week !== undefined) {
    if (!isValidDateStr(query.week)) throw fail(400, "Week must be a date (YYYY-MM-DD) in that week.");
    const monday = addDays(query.week, -((dayOfWeek(query.week) + 6) % 7));
    return { period: "week", from: monday, to: addDays(monday, 6) };
  }
  if (query.month !== undefined) {
    if (typeof query.month !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(query.month)) throw fail(400, "Month must be in YYYY-MM format.");
    const { start, end } = monthBounds(query.month);
    return { period: "month", from: start, to: end };
  }
  const { from, to } = query;
  if (!isValidDateStr(from) || !isValidDateStr(to)) throw fail(400, "Give a week, a month, or from and to dates (YYYY-MM-DD).");
  if (to < from) throw fail(400, "The end date can't be before the start date.");
  if (datesBetween(from, to).length > MAX_STATUS_DAYS) throw fail(400, `A report covers at most ${MAX_STATUS_DAYS} days.`);
  return { period: "range", from, to };
};

// One employee's days (darStatusService) -> counts. Pure.
//   now: Date; only days whose deadline has passed count as due.
export const summarizeDarDays = (days, now = new Date()) => {
  const due = days.filter((day) => day.expected && new Date(day.deadline) <= now);
  const sent = days.filter((day) => day.report && day.report.overallStatus !== "Draft");
  const submittedDue = due.filter((day) => day.report && day.report.overallStatus !== "Draft").length;
  const hours = round2(sent.reduce((sum, day) => sum + (day.report.totalHours || 0), 0));
  const byStatus = (status) => sent.filter((day) => day.report.overallStatus === status).length;
  return {
    due: due.length,
    submitted: sent.length,
    onTime: sent.filter((day) => day.report.isLate === false).length,
    late: sent.filter((day) => day.report.isLate === true).length,
    missing: days.filter((day) => day.status === "missing").length,
    approved: byStatus("Approved"),
    revision: byStatus("Revision Required"),
    rejected: byStatus("Rejected"),
    awaitingReview: sent.filter((day) => ["Submitted", "Under Review"].includes(day.report.overallStatus)).length,
    hours,
    averageHours: sent.length ? round2(hours / sent.length) : null,
    // Submitted / due, in percent; null when nothing was due.
    submissionRate: due.length ? Math.round((submittedDue / due.length) * 1000) / 10 : null,
  };
};

const COUNT_KEYS = ["due", "submitted", "onTime", "late", "missing", "approved", "revision", "rejected", "awaitingReview", "hours"];

export const totalsOf = (rows) => {
  const totals = Object.fromEntries(COUNT_KEYS.map((key) => [key, round2(rows.reduce((sum, row) => sum + row[key], 0))]));
  totals.averageHours = totals.submitted ? round2(totals.hours / totals.submitted) : null;
  const submittedDue = rows.reduce((sum, row) => sum + (row.submissionRate === null ? 0 : (row.submissionRate / 100) * row.due), 0);
  totals.submissionRate = totals.due ? Math.round((submittedDue / totals.due) * 1000) / 10 : null;
  return totals;
};

const nameOf = (employee) =>
  [employee.personal?.firstName, employee.personal?.middleName, employee.personal?.lastName].filter(Boolean).join(" ") || employee.user?.name || "Employee";

export const buildDarReport = async (query = {}, { permissions = [], employee = null, now = new Date() } = {}) => {
  const range = darReportRange(query);
  const { employeeIds } = await scopedEmployeeIds({ permissions, employee, org: "dar.org.read", team: "dar.team.read", includeInactive: true });

  const filter = {
    joiningDate: { $lte: new Date(`${range.to}T23:59:59Z`) },
    $or: [{ "employment.lastWorkingDate": null }, { "employment.lastWorkingDate": { $gte: range.from } }],
  };
  if (employeeIds !== null) filter._id = { $in: employeeIds };
  if (query.employee !== undefined) {
    if (typeof query.employee !== "string" || !/^[a-f\d]{24}$/i.test(query.employee)) throw fail(400, "Invalid employee.");
    assertInScope(employeeIds, query.employee, "You can see only your own reports and your team's.");
    filter._id = query.employee;
  }
  if (query.department !== undefined && query.department !== "") {
    if (typeof query.department !== "string" || query.department.length > 100) throw fail(400, "Invalid department.");
    filter.department = query.department;
  }

  const employees = await Employee.find(filter)
    .select("employeeId department personal.firstName personal.middleName personal.lastName user company locationId joiningDate employment.lastWorkingDate")
    .populate("user", "name")
    .sort({ employeeId: 1 })
    .limit(2000)
    .lean();
  const statuses = await loadDayStatuses(employees, { from: range.from, to: range.to, now });

  const rows = employees.map((item) => {
    const days = statuses.get(String(item._id)) || [];
    return {
      employee: { _id: item._id, employeeId: item.employeeId || "", name: nameOf(item), department: item.department || "" },
      ...summarizeDarDays(days, now),
      // Each day for the weekly view: status and hours.
      days: range.period === "month" || range.period === "range" ? undefined : days.map((day) => ({ date: day.date, status: day.status, hours: day.report?.totalHours ?? null, leave: day.leave })),
    };
  });

  return { ...range, today: todayStr(), rows, totals: totalsOf(rows) };
};

const rate = (value) => (value === null ? "No data" : `${value}%`);
const avg = (value) => (value === null ? "No data" : value);

// One row per employee, then the totals. Pure.
export const darReportCsv = (report) => {
  const headers = [
    "Employee ID",
    "Name",
    "Department",
    "DARs due",
    "Submitted",
    "On time",
    "Late",
    "Missing",
    "Approved",
    "Revision required",
    "Rejected",
    "Awaiting review",
    "Hours",
    "Average hours per DAR",
    "Submission rate",
  ];
  const line = (row) => [row.due, row.submitted, row.onTime, row.late, row.missing, row.approved, row.revision, row.rejected, row.awaitingReview, row.hours, avg(row.averageHours), rate(row.submissionRate)];
  const rows = report.rows.map((row) => [row.employee.employeeId, row.employee.name, row.employee.department, ...line(row)]);
  rows.push(["", "Total", "", ...line(report.totals)]);
  return toCsv(headers, rows);
};
