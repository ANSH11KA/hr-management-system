// Home dashboard, employee version (docs/HOME_DASHBOARD.md, part D): one
// month of the signed-in employee's own data. Every query is filtered by
// the employee's own id; nothing about other people is loaded or returned
// (no organisation or team counts, no other names).
//
//   days           every date of the month: day kind (working, weekly off,
//                  holiday), own attendance status and times, approved leave
//   summary        the month's counts, the same as the Attendance page
//                  (attendanceService.myHistoryService)
//   holidays       the holidays that apply to the employee (company,
//                  location, chosen optional holidays)
//   announcements  published to the employee (audience), not scheduled ones
//   tasks          own important tasks (High or Urgent, not completed) due
//                  this month; overdueTasks: those due before today. Both
//                  null without a task read code.

import Announcement from "../../announcements/models/Announcement.js";
import LeaveRequest from "../../leave/models/LeaveRequest.js";
import TaskAssignment from "../../tasks/models/TaskAssignment.js";
import { myHistoryService } from "../../attendance/services/attendanceService.js";
import { leaveDaysByDate } from "../../attendance/services/attendanceDays.js";
import { loadEmployeeCalendar } from "../../attendance/services/workCalendar.js";
import { audienceIncludes } from "../../../shared/utils/audience.js";
import { monthBounds } from "../../../shared/utils/rules.js";
import { todayStr } from "../../../shared/utils/time.js";
import { IMPORTANT_PRIORITIES, addDays, announcementDay, istDate } from "./overviewRules.js";

const fail = (status, message) => Object.assign(new Error(message), { status });

const MONTH = /^(\d{4})-(0[1-9]|1[0-2])$/;
const TASK_READ = ["task_assignment.org.read", "task_assignment.team.read", "task_assignment.read"];
const MAX_TASKS = 200;

const istStart = (date) => new Date(`${date}T00:00:00+05:30`);

// One entry per date of the month. Pure.
//   items       own attendance items of the month (records plus the
//               synthetic Absent / Leave days of past working days)
//   calendar    the employee's work calendar (dayKind, holidayOn)
//   leaveByDate approved leave per date (attendanceDays.leaveDaysByDate)
export const myDays = ({ month, today, items = [], calendar, leaveByDate = new Map() }) => {
  const { start, end } = monthBounds(month);
  const byDate = new Map(items.map((item) => [item.date, item]));
  const days = [];
  for (let date = start; date <= end; date = addDays(date, 1)) {
    const kind = calendar?.dayKind ? calendar.dayKind(date) : "working";
    const record = byDate.get(date) || null;
    const leave = leaveByDate.get(date) || null;
    days.push({
      date,
      kind,
      holiday: kind === "holiday" ? calendar.holidayOn(date)?.name || null : null,
      future: date > today,
      status: record?.status || null,
      isLate: Boolean(record?.isLate),
      leftEarly: Boolean(record?.flags?.includes?.("left_early")),
      checkInAt: record?.checkInAt || null,
      checkOutAt: record?.checkOutAt || null,
      workingMinutes: record?.workingMinutes > 0 ? record.workingMinutes : null,
      leave: leave ? { leaveType: leave.leaveType || null, dayType: leave.dayType, halfDaySession: leave.halfDaySession || null } : null,
    });
  }
  return days;
};

export const buildMyHome = async ({ permissions = [], employee, month: requested, now = new Date() }) => {
  if (!employee?._id) throw fail(403, "Your dashboard needs an employee profile.");
  if (!permissions.includes("attendance.own.read")) throw fail(403, "Your dashboard needs attendance.own.read.");

  const today = todayStr(now);
  const month = requested || today.slice(0, 7);
  if (typeof month !== "string" || !MONTH.test(month)) throw fail(400, "Month must be YYYY-MM.");

  const { start: from, end: to } = monthBounds(month);
  const start = istStart(from);
  const end = istStart(addDays(to, 1));
  const me = employee._id;

  const canTasks = TASK_READ.some((code) => permissions.includes(code));
  const canAnnouncements = permissions.includes("announcement.read") || permissions.includes("announcement.manage");
  const taskBase = { assignedTo: me, isActive: true, priority: { $in: [...IMPORTANT_PRIORITIES] }, status: { $ne: "Completed" } };

  const [history, calendar, leaves, tasks, overdueTasks, announcements] = await Promise.all([
    myHistoryService(employee, month),
    loadEmployeeCalendar(employee, { from, to }),
    // The whole month's approved leave (the history adds it only to past days).
    LeaveRequest.find({ employee: me, status: "Approved", startDate: { $lt: end }, endDate: { $gte: start } })
      .select("employee leaveType startDate endDate dayType halfDaySession")
      .lean(),
    canTasks
      ? TaskAssignment.find({ ...taskBase, dueDate: { $gte: start, $lt: end } })
          .select("title priority status dueDate")
          .sort({ dueDate: 1 })
          .limit(MAX_TASKS)
          .lean()
      : null,
    canTasks ? TaskAssignment.countDocuments({ ...taskBase, dueDate: { $lt: istStart(today) } }) : null,
    canAnnouncements
      ? Announcement.find({
          status: "Published",
          $or: [{ publishAt: { $gte: start, $lt: end } }, { publishAt: null, publishedAt: { $gte: start, $lt: end } }],
        })
          .select("title priority important audience publishAt publishedAt createdAt")
          .lean()
      : [],
  ]);
  if (history.statusCode !== 200) throw fail(history.statusCode, history.data?.message || "Attendance could not be loaded.");

  const leaveByDate = leaveDaysByDate(leaves, from, to);
  const days = myDays({ month, today, items: history.data.items, calendar, leaveByDate });

  const holidays = [];
  for (let date = from; date <= to; date = addDays(date, 1)) {
    const holiday = calendar.holidayOn(date);
    if (holiday) holidays.push({ _id: holiday._id || date, date, title: holiday.name, type: holiday.type || null });
  }

  const shownAnnouncements = announcements.filter((a) => (!a.publishAt || new Date(a.publishAt) <= now) && audienceIncludes(a.audience, employee));

  return {
    month,
    today,
    level: "self",
    days,
    summary: history.data.summary || {},
    holidays,
    announcements: shownAnnouncements.map((a) => ({
      _id: a._id,
      date: announcementDay(a),
      title: a.title,
      important: Boolean(a.important || a.priority === "Urgent"),
      scheduled: false,
      time: a.publishAt || a.publishedAt || null,
    })),
    tasks: tasks ? tasks.map((t) => ({ _id: t._id, date: istDate(t.dueDate), title: t.title, priority: t.priority, status: t.status })) : null,
    overdueTasks,
  };
};
