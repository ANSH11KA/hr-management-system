// Monthly attendance report: one row per employee for a month, with the
// day-by-day codes (a muster roll) and the totals HR and payroll read.
//
// summarizeEmployeeMonth is pure (tests: test/attendanceReport.test.js);
// buildMonthlyReport loads its inputs.
//
// Day codes
//   P   Present           HD  Half Day          A   Absent
//   L   Leave (full day)  HL  half-day leave, no attendance for the rest
//   WO  weekly off        H   holiday
//   WO* / H*  worked on a weekly off / holiday
//   ""  not employed that day, or a day still to come (today without a
//       record counts once it has one)

import mongoose from "mongoose";

import Attendance from "../models/Attendance.js";
import Employee from "../../employees/models/Employee.js";
import LeaveRequest from "../../leave/models/LeaveRequest.js";
import { getSubordinateIds } from "../../leave/services/leaveService.js";
import { addDays, monthBounds } from "../../../shared/utils/rules.js";
import { todayStr } from "../../../shared/utils/time.js";
import { toCsv } from "../../../shared/utils/csv.js";
import { leaveDaysByDate } from "./attendanceDays.js";
import { loadEmployeeCalendars } from "./workCalendar.js";

const httpError = (statusCode, message) => Object.assign(new Error(message), { statusCode });

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

export const DAY_CODES = Object.freeze({
  Present: "P",
  Late: "P", // older records
  "Half Day": "HD",
  Absent: "A",
  Leave: "L",
});

// The totals of a row, in report order, with their column headings.
export const TOTAL_COLUMNS = Object.freeze([
  ["workingDays", "Working days"],
  ["present", "Present"],
  ["halfDay", "Half day"],
  ["absent", "Absent"],
  ["leave", "Leave"],
  ["halfDayLeave", "Half-day leave"],
  ["weeklyOffs", "Weekly offs"],
  ["holidays", "Holidays"],
  ["workedOnOffDay", "Worked on off day"],
  ["late", "Late"],
  ["earlyDeparture", "Early departure"],
  ["missedPunch", "Missed punch"],
  ["workedHours", "Worked hours"],
]);

const emptyTotals = () => Object.fromEntries(TOTAL_COLUMNS.map(([key]) => [key, 0]));

// One employee's month. Pure.
//   month: "YYYY-MM"; today: "YYYY-MM-DD" (IST)
//   joiningDate / exitDate: "YYYY-MM-DD" or null (exitDate is the first
//     day no longer employed)
//   records: the employee's Attendance records of the month
//   leaveByDate: attendanceDays.leaveDaysByDate of their approved leave
//   calendar: workCalendar.makeCalendar for the employee
// Returns { days: { date: code }, totals }.
export const summarizeEmployeeMonth = ({ month, today, joiningDate = null, exitDate = null, records = [], leaveByDate = new Map(), calendar }) => {
  const { start, end } = monthBounds(month);
  const byDate = new Map(records.map((record) => [record.date, record]));
  const totals = emptyTotals();
  let workedMinutes = 0;
  const days = {};

  for (let date = start; date <= end; date = addDays(date, 1)) {
    const record = byDate.get(date) || null;
    const employed = (!joiningDate || date >= joiningDate) && (!exitDate || date < exitDate);
    // Today counts only once there is a record; later days not at all.
    if (!employed || date > today || (date === today && !record)) {
      days[date] = "";
      continue;
    }

    const kind = calendar.dayKind(date);
    const leave = leaveByDate.get(date) || null;
    if (record) workedMinutes += Number(record.workingMinutes) || 0;

    if (kind !== "working") {
      const code = kind === "holiday" ? "H" : "WO";
      totals[kind === "holiday" ? "holidays" : "weeklyOffs"] += 1;
      if (record?.checkInAt) totals.workedOnOffDay += 1;
      days[date] = record?.checkInAt ? `${code}*` : code;
      continue;
    }

    totals.workingDays += 1;
    if (leave?.dayType === "HalfDay") totals.halfDayLeave += 1;

    if (record) {
      const code = DAY_CODES[record.status] || "A";
      days[date] = code;
      if (code === "P") totals.present += 1;
      else if (code === "HD") totals.halfDay += 1;
      else if (code === "L") totals.leave += 1;
      else totals.absent += 1;
      if (record.isLate) totals.late += 1;
      const flags = record.flags || [];
      if (flags.includes("left_early")) totals.earlyDeparture += 1;
      if (flags.includes("missed_punch")) totals.missedPunch += 1;
      continue;
    }

    if (leave?.dayType === "FullDay") {
      days[date] = "L";
      totals.leave += 1;
    } else {
      // No record: Absent; with half-day leave, the other half is absent.
      days[date] = leave ? "HL" : "A";
      totals.absent += 1;
    }
  }

  totals.workedHours = Math.round((workedMinutes / 60) * 100) / 100;
  return { days, totals };
};

// Sum of rows' totals (workedHours rounded to 2 decimals).
export const sumTotals = (rows) => {
  const totals = emptyTotals();
  for (const row of rows) for (const [key] of TOTAL_COLUMNS) totals[key] += Number(row.totals[key]) || 0;
  totals.workedHours = Math.round(totals.workedHours * 100) / 100;
  return totals;
};

const nameOf = (employee) =>
  [employee.personal?.firstName, employee.personal?.middleName, employee.personal?.lastName].filter(Boolean).join(" ") ||
  employee.user?.name ||
  "Employee";

const dateOf = (value) => (value ? todayStr(new Date(value)) : null);

// GET /attendance/reports/monthly?month=YYYY-MM&company=&department=
//   scope: "org" (attendance.org.read) or "team" (direct and indirect
//   reports of managerEmployeeId)
// Employees employed for at least one day of the month: active or on
// probation, or with an exit date after the month's first day.
export const buildMonthlyReport = async (query = {}, { scope, managerEmployeeId = null, today = todayStr() } = {}) => {
  const month = typeof query.month === "string" ? query.month.trim() : "";
  if (!MONTH.test(month)) throw httpError(400, "Month must be in YYYY-MM format.");
  const { start, end } = monthBounds(month);
  if (start > today) throw httpError(400, "That month hasn't started yet.");

  const filter = {
    joiningDate: { $lte: new Date(`${end}T23:59:59.999+05:30`) },
    $or: [{ employmentStatus: { $in: ["active", "probation"] } }, { "employment.exitDate": { $gt: start } }],
  };
  if (query.company) {
    if (!mongoose.isValidObjectId(query.company)) throw httpError(400, "Invalid company.");
    filter.company = query.company;
  }
  if (query.department) {
    if (typeof query.department !== "string") throw httpError(400, "Invalid department.");
    filter.department = query.department;
  }
  if (scope === "team") {
    if (!managerEmployeeId) throw httpError(403, "Employee profile not found. Please contact HR.");
    filter._id = { $in: await getSubordinateIds(managerEmployeeId) };
  } else if (scope !== "org") {
    throw httpError(403, "You are not allowed to view this report.");
  }

  const employees = await Employee.find(filter)
    .select("employeeId department designation personal.firstName personal.middleName personal.lastName user company locationId joiningDate employment.exitDate")
    .populate("user", "name")
    .sort({ employeeId: 1 })
    .lean();
  const ids = employees.map((employee) => employee._id);

  const [records, leaves, calendars] = await Promise.all([
    ids.length
      ? Attendance.find({ employee: { $in: ids }, date: { $gte: start, $lte: end } })
          .select("employee date status isLate flags checkInAt workingMinutes")
          .lean()
      : [],
    ids.length
      ? LeaveRequest.find({
          employee: { $in: ids },
          status: "Approved",
          startDate: { $lte: new Date(`${end}T23:59:59.999+05:30`) },
          endDate: { $gte: new Date(`${start}T00:00:00+05:30`) },
        })
          .select("employee leaveType startDate endDate dayType halfDaySession")
          .lean()
      : [],
    loadEmployeeCalendars(employees, { from: start, to: end }),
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
  const recordsByEmployee = group(records);
  const leavesByEmployee = group(leaves);

  const rows = employees.map((employee) => {
    const key = String(employee._id);
    const { days, totals } = summarizeEmployeeMonth({
      month,
      today,
      joiningDate: dateOf(employee.joiningDate),
      exitDate: employee.employment?.exitDate || null,
      records: recordsByEmployee.get(key) || [],
      leaveByDate: leaveDaysByDate(leavesByEmployee.get(key) || [], start, end),
      calendar: calendars.get(key),
    });
    return {
      employee: {
        _id: employee._id,
        employeeId: employee.employeeId || "",
        name: nameOf(employee),
        department: employee.department || "",
        designation: employee.designation || "",
      },
      days,
      totals,
    };
  });

  const dates = [];
  for (let date = start; date <= end; date = addDays(date, 1)) dates.push(date);

  return { month, from: start, to: end, today, dates, rows, totals: sumTotals(rows) };
};

// The report as CSV: employee, one column per day (its date's day of the
// month), then the totals; a last row with the column totals. Pure.
export const monthlyReportCsv = (report) => {
  const headers = [
    "Employee ID",
    "Name",
    "Department",
    "Designation",
    ...report.dates.map((date) => date.slice(8)),
    ...TOTAL_COLUMNS.map(([, label]) => label),
  ];
  const rows = report.rows.map((row) => [
    row.employee.employeeId,
    row.employee.name,
    row.employee.department,
    row.employee.designation,
    ...report.dates.map((date) => row.days[date] || ""),
    ...TOTAL_COLUMNS.map(([key]) => row.totals[key]),
  ]);
  rows.push(["", "Total", "", "", ...report.dates.map(() => ""), ...TOTAL_COLUMNS.map(([key]) => report.totals[key])]);
  return toCsv(headers, rows);
};
