// Per-day DAR status for employees over a date range: expected or not
// (work calendar and full-day leave), and what was submitted
// (darRules.dayStatus). Used by "my DAR status", the weekly and monthly
// reports and the dashboards.

import DailyReport from "../models/DailyReport.js";
import LeaveRequest from "../../leave/models/LeaveRequest.js";
import Company from "../../organization/models/Company.js";
import { loadEmployeeCalendars } from "../../attendance/services/workCalendar.js";
import { addDays } from "../../../shared/utils/rules.js";
import { DEFAULT_DEADLINE_TIME, darDeadline, dayStatus, isDarExpected, leaveDayMap } from "./darRules.js";

export const MAX_STATUS_DAYS = 93;

const idOf = (value) => String(value?._id || value || "");
const dateOf = (value) => (value ? new Date(value).toISOString().slice(0, 10) : "");

export const datesBetween = (from, to) => {
  const dates = [];
  for (let date = from; date <= to; date = addDays(date, 1)) dates.push(date);
  return dates;
};

// employees: [{ _id, company, locationId, joiningDate, employment.lastWorkingDate }]
// (no DAR expected before joining or after the last working day)
// Returns Map(employeeId -> [{ date, expected, status, deadline, report }])
// where report is { _id, overallStatus, isLate, totalHours } or null.
export const loadDayStatuses = async (employees, { from, to, now = new Date() }) => {
  const ids = employees.map((employee) => employee._id);
  const companyIds = [...new Set(employees.map((employee) => idOf(employee.company)).filter(Boolean))];
  const [calendars, leaves, reports, companies] = await Promise.all([
    loadEmployeeCalendars(employees, { from, to }),
    LeaveRequest.find({
      employee: { $in: ids },
      status: "Approved",
      startDate: { $lte: new Date(`${to}T23:59:59Z`) },
      endDate: { $gte: new Date(`${from}T00:00:00Z`) },
    })
      .select("employee startDate endDate dayType")
      .lean(),
    DailyReport.find({ employee: { $in: ids }, reportDate: { $gte: from, $lte: to } })
      .select("employee reportDate overallStatus isLate totalHours submittedAt tasks.hoursSpent")
      .lean(),
    companyIds.length ? Company.find({ _id: { $in: companyIds } }).select("darDeadlineTime").lean() : [],
  ]);

  const deadlineTime = new Map(companies.map((company) => [String(company._id), company.darDeadlineTime || DEFAULT_DEADLINE_TIME]));
  const leavesBy = new Map();
  for (const leave of leaves) {
    const key = idOf(leave.employee);
    if (!leavesBy.has(key)) leavesBy.set(key, []);
    leavesBy.get(key).push(leave);
  }
  const reportBy = new Map(reports.map((report) => [`${idOf(report.employee)}|${report.reportDate}`, report]));
  const dates = datesBetween(from, to);

  const out = new Map();
  for (const employee of employees) {
    const key = idOf(employee._id);
    const leaveDays = leaveDayMap(leavesBy.get(key) || [], from, to);
    const calendar = calendars.get(key);
    const time = deadlineTime.get(idOf(employee.company)) || DEFAULT_DEADLINE_TIME;
    out.set(
      key,
      dates.map((date) => {
        const expected = isDarExpected({ date, calendar, leaveDays, joiningDate: dateOf(employee.joiningDate), exitDate: employee.employment?.lastWorkingDate || "" });
        const report = reportBy.get(`${key}|${date}`) || null;
        const deadline = darDeadline(date, time);
        return {
          date,
          expected,
          leave: leaveDays.get(date) || null,
          status: dayStatus({ expected, report, deadline, now }),
          deadline,
          // Older reports have no stored total: the sum of their lines.
          report: report
            ? {
                _id: report._id,
                overallStatus: report.overallStatus,
                isLate: report.isLate,
                totalHours: report.totalHours ?? Math.round((report.tasks || []).reduce((sum, line) => sum + (Number(line.hoursSpent) || 0), 0) * 100) / 100,
              }
            : null,
        };
      })
    );
  }
  return out;
};
