// Home dashboard (docs/HOME_DASHBOARD.md): loads one day's overview and a
// month's calendar for the user's scope. Rules: overviewRules.js.
//
// Scope follows the attendance permissions: attendance.org.read is the
// organisation, attendance.team.read the manager's direct and indirect
// reports. Anyone else gets 403 here (employees keep their own dashboard).

import Attendance from "../../attendance/models/Attendance.js";
import Holiday from "../../attendance/models/Holiday.js";
import LeaveRequest from "../../leave/models/LeaveRequest.js";
import Employee from "../../employees/models/Employee.js";
import TaskAssignment from "../../tasks/models/TaskAssignment.js";
import Announcement from "../../announcements/models/Announcement.js";
import { ACTIVE_STATUSES, getSubordinateIds, scopeLevel } from "../../employees/services/teamScope.js";
import { loadCalendar } from "../../attendance/services/workCalendar.js";
import { audienceIncludes } from "../../../shared/utils/audience.js";
import { isValidDateStr, todayStr } from "../../../shared/utils/time.js";
import { objectId } from "../../../shared/validation/inputs.js";
import {
  HOURS_DAYS,
  IMPORTANT_PRIORITIES,
  PRESENT_DAYS,
  PRESENT_STATUSES,
  addDays,
  announcementDay,
  dayCounts,
  departmentRows,
  hoursSeries,
  importantTaskCounts,
  istDate,
  lastWorkingDays,
  presentSeries,
} from "./overviewRules.js";

const fail = (status, message) => Object.assign(new Error(message), { status });

const ATTENDANCE_SCOPE = { org: "attendance.org.read", team: "attendance.team.read" };
const TASK_READ = ["task_assignment.org.read", "task_assignment.team.read", "task_assignment.read"];

// ---------------------------------------------------------------------
// Scope
// ---------------------------------------------------------------------

const EMPLOYEE_FIELDS = "_id department company joiningDate exitDate";

export const loadScope = async ({ permissions = [], employee }) => {
  const level = scopeLevel(permissions, ATTENDANCE_SCOPE);
  if (level === "org") {
    const employees = await Employee.find({ employmentStatus: { $in: [...ACTIVE_STATUSES] } }).select(EMPLOYEE_FIELDS).lean();
    return { level, employees };
  }
  if (level === "team") {
    if (!employee?._id) throw fail(403, "A team dashboard needs an employee profile.");
    const ids = await getSubordinateIds(employee._id);
    const employees = ids.length
      ? await Employee.find({ _id: { $in: ids }, employmentStatus: { $in: [...ACTIVE_STATUSES] } }).select(EMPLOYEE_FIELDS).lean()
      : [];
    return { level, employees };
  }
  throw fail(403, "The organisation and team dashboard needs attendance.team.read or attendance.org.read.");
};

// Working days for the scope: a date is a working day when it is one for
// any company in scope; otherwise a holiday (with its name) or a weekly off.
const loadDayKinds = async (employees, from, to) => {
  const companyIds = [...new Set(employees.map((employee) => (employee.company ? String(employee.company) : null)))];
  const calendars = await Promise.all((companyIds.length ? companyIds : [null]).map((companyId) => loadCalendar({ companyId, from, to })));
  const dayKind = (date) => {
    if (calendars.some((calendar) => calendar.isWorkingDay(date))) return { kind: "working", holiday: null };
    const holiday = calendars.map((calendar) => calendar.holidayOn(date)).find(Boolean);
    return holiday ? { kind: "holiday", holiday: holiday.name } : { kind: "weekly_off", holiday: null };
  };
  return { dayKind, isWorkingDay: (date) => dayKind(date).kind === "working" };
};

const taskScopeFilter = ({ permissions = [] }, employeeIds) => {
  if (!TASK_READ.some((code) => permissions.includes(code))) return null;
  if (permissions.includes("task_assignment.org.read")) return {};
  return { assignedTo: { $in: employeeIds } };
};

// ---------------------------------------------------------------------
// Overview of one day
// ---------------------------------------------------------------------

const CACHE_MS = 60_000;
const cache = new Map();

export const clearOverviewCache = () => cache.clear();

export const buildOverview = async ({ permissions = [], employee, date: requested }) => {
  const today = todayStr();
  const date = requested || today;
  if (!isValidDateStr(date)) throw fail(400, "Date must be YYYY-MM-DD.");

  const scope = await loadScope({ permissions, employee });
  const cacheKey = scope.level === "org" ? `org:${date}:${today}` : null;
  const hit = cacheKey && cache.get(cacheKey);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.value;

  const ids = scope.employees.map((e) => e._id);
  const { dayKind, isWorkingDay } = await loadDayKinds(scope.employees, addDays(date, -60), date);
  const seriesEnd = date > today ? today : date;
  const presentDays = lastWorkingDays(seriesEnd, PRESENT_DAYS, isWorkingDay);
  const hoursDays = lastWorkingDays(seriesEnd, HOURS_DAYS, isWorkingDay);
  const seriesDates = [...new Set([...presentDays, ...hoursDays])];

  const start = new Date(`${date}T00:00:00+05:30`);
  const nextDay = new Date(start.getTime() + 24 * 60 * 60 * 1000);
  const taskFilter = taskScopeFilter({ permissions }, ids);

  const [records, leaveIds, seriesRows, tasks] = await Promise.all([
    ids.length ? Attendance.find({ date, employee: { $in: ids } }).select("employee status checkInAt isLate").lean() : [],
    ids.length
      ? LeaveRequest.find({ status: "Approved", employee: { $in: ids }, startDate: { $lt: nextDay }, endDate: { $gte: start } }).distinct("employee")
      : [],
    ids.length && seriesDates.length
      ? Attendance.aggregate([
          { $match: { date: { $in: seriesDates }, employee: { $in: ids }, checkInAt: { $ne: null }, status: { $in: [...PRESENT_STATUSES] } } },
          {
            $group: {
              _id: "$date",
              present: { $sum: 1 },
              minutes: { $sum: { $cond: [{ $gt: ["$workingMinutes", 0] }, "$workingMinutes", 0] } },
              withMinutes: { $sum: { $cond: [{ $gt: ["$workingMinutes", 0] }, 1, 0] } },
            },
          },
        ])
      : [],
    taskFilter
      ? TaskAssignment.find({ ...taskFilter, isActive: true, priority: { $in: [...IMPORTANT_PRIORITIES] }, status: { $ne: "Completed" }, dueDate: { $lt: nextDay } })
          .select("priority status dueDate isActive")
          .lean()
      : null,
  ]);

  const kind = dayKind(date);
  const counts = dayCounts({ employees: scope.employees, records, leaveIds, date, today, dayKind: kind.kind });
  const value = {
    date,
    today,
    level: scope.level,
    day: { kind: kind.kind, holiday: kind.holiday, future: date > today },
    counts,
    importantTasks: tasks ? importantTaskCounts(tasks, date) : null,
    departments: counts.present === null ? [] : departmentRows(scope.employees, records),
    presentByDay: presentSeries(presentDays, seriesRows),
    hoursByDay: hoursSeries(hoursDays, seriesRows),
  };
  if (cacheKey) cache.set(cacheKey, { at: Date.now(), value });
  return value;
};

// ---------------------------------------------------------------------
// Month calendar
// ---------------------------------------------------------------------

const MONTH = /^(\d{4})-(0[1-9]|1[0-2])$/;
const MAX_TASKS = 500;

const person = { path: "assignedTo", select: "personal.firstName personal.lastName employeeId" };
const nameOf = (employee) =>
  [employee?.personal?.firstName, employee?.personal?.lastName].filter(Boolean).join(" ") || employee?.employeeId || "";

export const buildCalendar = async ({ permissions = [], employee, month: requested, company }) => {
  const today = todayStr();
  const month = requested || today.slice(0, 7);
  if (!MONTH.test(month)) throw fail(400, "Month must be YYYY-MM.");
  const from = `${month}-01`;
  const to = addDays(addDays(from, 32).slice(0, 7) + "-01", -1);

  const scope = await loadScope({ permissions, employee });
  const ids = scope.employees.map((e) => e._id);
  const start = new Date(`${from}T00:00:00+05:30`);
  const end = new Date(`${addDays(to, 1)}T00:00:00+05:30`);

  // Holidays: HR may pick a company; otherwise the user's company (or
  // every company for HR without a profile).
  // ?company= must be one valid id (not a list).
  const picked = company === undefined ? undefined : objectId(String(company), { label: "Company" });
  const companyId = scope.level === "org" ? picked || employee?.company || null : employee?.company || null;
  const holidayFilter = { isActive: true, date: { $gte: from, $lte: to }, ...(companyId ? { company: companyId } : {}) };

  const canManageAnnouncements = permissions.includes("announcement.manage");
  const canReadAnnouncements = canManageAnnouncements || permissions.includes("announcement.read");
  const taskFilter = taskScopeFilter({ permissions }, ids);
  const pastEnd = to < today ? to : today;

  const [holidays, announcements, tasks, presentRows] = await Promise.all([
    Holiday.find(holidayFilter).select("date name type company").sort({ date: 1 }).lean(),
    canReadAnnouncements
      ? Announcement.find({
          status: "Published",
          $or: [{ publishAt: { $gte: start, $lt: end } }, { publishAt: null, publishedAt: { $gte: start, $lt: end } }],
        })
          .select("title priority important audience publishAt publishedAt createdAt")
          .lean()
      : [],
    taskFilter
      ? TaskAssignment.find({ ...taskFilter, isActive: true, priority: { $in: [...IMPORTANT_PRIORITIES] }, status: { $ne: "Completed" }, dueDate: { $gte: start, $lt: end } })
          .select("title priority status dueDate assignedTo")
          .populate(person)
          .sort({ dueDate: 1 })
          .limit(MAX_TASKS)
          .lean()
      : [],
    ids.length && from <= pastEnd
      ? Attendance.aggregate([
          { $match: { date: { $gte: from, $lte: pastEnd }, employee: { $in: ids }, checkInAt: { $ne: null }, status: { $in: [...PRESENT_STATUSES] } } },
          { $group: { _id: "$date", present: { $sum: 1 } } },
        ])
      : [],
  ]);

  // Announcements: managers of announcements see scheduled ones too;
  // others only what has been published to them.
  const now = new Date();
  const shownAnnouncements = announcements.filter(
    (a) =>
      canManageAnnouncements ||
      ((!a.publishAt || new Date(a.publishAt) <= now) && audienceIncludes(a.audience, employee))
  );

  return {
    month,
    today,
    level: scope.level,
    holidays: holidays.map((h) => ({ _id: h._id, date: h.date, title: h.name, type: h.type || null, company: h.company })),
    announcements: shownAnnouncements.map((a) => ({
      _id: a._id,
      date: announcementDay(a),
      title: a.title,
      important: Boolean(a.important || a.priority === "Urgent"),
      scheduled: Boolean(a.publishAt && new Date(a.publishAt) > now),
      time: a.publishAt || a.publishedAt || null,
    })),
    tasks: tasks.map((t) => ({ _id: t._id, date: istDate(t.dueDate), title: t.title, priority: t.priority, status: t.status, assignee: nameOf(t.assignedTo) })),
    presentByDate: Object.fromEntries(presentRows.map((row) => [row._id, row.present])),
  };
};
