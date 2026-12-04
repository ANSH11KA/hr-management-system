import Attendance from "../models/Attendance.js";
import DailyReport from "../models/DailyReport.js";
import LeaveRequest from "../models/LeaveRequest.js";
import { todayStr } from "./time.js";

const DAY = 24 * 60 * 60 * 1000;
const PRESENT = ["Present", "Half Day", "Late"];
const SUBMITTED = ["Submitted", "Under Review", "Approved", "Revision Required"];

// The last n business dates (YYYY-MM-DD), oldest first, ending today.
export const lastDates = (n = 7) => {
  const [y, m, d] = todayStr().split("-").map(Number);
  const base = Date.UTC(y, m - 1, d);
  return Array.from({ length: n }, (_, i) => new Date(base - (n - 1 - i) * DAY).toISOString().slice(0, 10));
};

const pick = (rows, dates, field = "count") => dates.map(d => rows.find(r => r._id === d)?.[field] ?? 0);

// Seven-day history for admin (all active employees) or a manager (their team).
export const getOrgTrends = async employeeIds => {
  const dates = lastDates();
  const total = employeeIds.length;
  const first = new Date(`${dates[0]}T00:00:00+05:30`);

  const [att, reps, requested, onLeave] = await Promise.all([
    Attendance.aggregate([
      { $match: { date: { $in: dates }, employee: { $in: employeeIds }, status: { $in: PRESENT }, checkInAt: { $ne: null } } },
      { $group: { _id: "$date", count: { $sum: 1 } } },
    ]),
    DailyReport.aggregate([
      { $match: { reportDate: { $in: dates }, employee: { $in: employeeIds }, overallStatus: { $in: SUBMITTED } } },
      { $group: { _id: "$reportDate", count: { $sum: 1 } } },
    ]),
    LeaveRequest.aggregate([
      { $match: { employee: { $in: employeeIds }, createdAt: { $gte: first } } },
      { $group: { _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt", timezone: "Asia/Kolkata" } }, count: { $sum: 1 } } },
    ]),
    Promise.all(dates.map(date => {
      const start = new Date(`${date}T00:00:00+05:30`);
      return LeaveRequest.countDocuments({ status: "Approved", employee: { $in: employeeIds }, startDate: { $lt: new Date(start.getTime() + DAY) }, endDate: { $gte: start } });
    })),
  ]);

  const present = pick(att, dates);
  const dars = pick(reps, dates);
  const absent = present.map((p, i) => Math.max(total - p - onLeave[i], 0));
  const missing = dars.map(x => Math.max(total - x, 0));
  const flat = dates.map(() => total);

  return {
    dates,
    activeEmployees: flat, teamSize: flat,
    presentToday: present, absentToday: absent, onLeaveToday: onLeave,
    pendingLeaves: pick(requested, dates), // leave requests raised per day
    darsToday: dars, darsSubmittedToday: dars,
    darsMissing: missing, darsMissingToday: missing,
    // pendingReviews, overdueReviews and openBlockers have no stored history yet.
  };
};

// Seven-day history for a single employee.
export const getEmployeeTrends = async employeeId => {
  const dates = lastDates();
  const [att, reps] = await Promise.all([
    Attendance.find({ employee: employeeId, date: { $in: dates } }).select("date workingMinutes").lean(),
    DailyReport.find({ employee: employeeId, reportDate: { $in: dates }, overallStatus: { $in: SUBMITTED } }).select("reportDate").lean(),
  ]);
  return {
    dates,
    workHours: dates.map(d => Math.round(((att.find(a => a.date === d)?.workingMinutes || 0) / 60) * 10) / 10),
    dars: dates.map(d => (reps.some(r => r.reportDate === d) ? 1 : 0)),
  };
};