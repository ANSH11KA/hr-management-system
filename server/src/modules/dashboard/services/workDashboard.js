// Work dashboard (GET /dashboard/work): tasks, DARs, hours, help
// requests, productivity and performance reviews. Each widget follows
// its own module's permissions and scope:
//   tasks        task_assignment.read / .team.read / .org.read
//   DAR          dar.own.read / dar.team.read / dar.org.read
//   help         help_request.read, help_request.manage (reviewing)
//   performance  performance.own.read / .team.read / .hr.manage
//   productivity needs team (or org) scope for both tasks and DARs
// Sections: me (one's own), team (direct and indirect reports, without
// oneself) and org (everyone). A widget at org level goes in org only.
// Numbers nothing backs are null ("No data"), never zero.

import Employee from "../../employees/models/Employee.js";
import Attendance from "../../attendance/models/Attendance.js";
import TaskAssignment from "../../tasks/models/TaskAssignment.js";
import TeamHelpRequest from "../../tasks/models/TeamHelpRequest.js";
import DailyReport from "../../daily-reports/models/DailyReport.js";
import LeaveRequest from "../../leave/models/LeaveRequest.js";
import PerformanceCycleReview from "../../performance/models/PerformanceCycleReview.js";
import { getSubordinateIds, sameId, scopeLevel } from "../../employees/services/teamScope.js";
import { TASK_SCOPE } from "../../tasks/services/taskAssignmentRules.js";
import { OPEN_STATUSES as OPEN_HELP } from "../../tasks/services/helpRequestRules.js";
import { loadDayStatuses } from "../../daily-reports/services/darStatusService.js";
import { loadFactsForMany } from "../../performance/services/performanceFacts.js";
import { buildPerformanceReport, byDepartment, reportTotals } from "../../performance/services/performanceReport.js";
import { OPEN_STATUSES as OPEN_REVIEWS, periodKeyFor, previousPeriodKey } from "../../performance/services/performanceRules.js";
import { todayStr } from "../../../shared/utils/time.js";
import { addDays } from "../../../shared/utils/rules.js";

const ACTIVE = ["active", "probation"];
const OPEN_TASK = ["Pending", "In Progress", "On Hold"];
const idOf = (value) => String(value?._id ?? value);
const round1 = (value) => Math.round(value * 10) / 10;
const istDate = (value) => (value instanceof Date && !Number.isNaN(value.getTime()) ? todayStr(value) : null);
const nameOf = (employee) =>
  [employee?.personal?.firstName, employee?.personal?.lastName].filter(Boolean).join(" ") || employee?.user?.name || employee?.employeeId || "";
const person = (employee) => ({ _id: employee._id, employeeId: employee.employeeId, name: nameOf(employee), department: employee.department || "" });

// --------------------------------------------------
// Pure summaries
// --------------------------------------------------

// tasks: [{ status, dueDate, completedAt }]; counts by status, overdue,
// completed this month (on time or late).
export const taskCounts = (tasks, { today }) => {
  const month = today.slice(0, 7);
  const open = tasks.filter((t) => OPEN_TASK.includes(t.status));
  const doneThisMonth = tasks.filter((t) => t.status === "Completed" && istDate(t.completedAt)?.slice(0, 7) === month);
  const onTime = doneThisMonth.filter((t) => istDate(t.completedAt) <= istDate(t.dueDate));
  return {
    pending: tasks.filter((t) => t.status === "Pending").length,
    inProgress: tasks.filter((t) => t.status === "In Progress").length,
    onHold: tasks.filter((t) => t.status === "On Hold").length,
    open: open.length,
    overdue: open.filter((t) => istDate(t.dueDate) && istDate(t.dueDate) < today).length,
    completedThisMonth: doneThisMonth.length,
    completedOnTimeThisMonth: onTime.length,
    onTimeRate: doneThisMonth.length ? round1((onTime.length / doneThisMonth.length) * 100) : null,
  };
};

// Open tasks due from today to `days` ahead, soonest first.
export const upcomingTasks = (tasks, { today, days = 7, limit = 5 }) => {
  const last = addDays(today, days);
  return tasks
    .filter((t) => OPEN_TASK.includes(t.status) && istDate(t.dueDate) >= today && istDate(t.dueDate) <= last)
    .sort((a, b) => a.dueDate - b.dueDate)
    .slice(0, limit)
    .map((t) => ({ _id: t._id, title: t.title, priority: t.priority, status: t.status, dueDate: istDate(t.dueDate), assignee: t.assignedTo?.personal ? person(t.assignedTo) : undefined }));
};

export const overdueTasks = (tasks, { today, limit = 5 }) =>
  tasks
    .filter((t) => OPEN_TASK.includes(t.status) && istDate(t.dueDate) && istDate(t.dueDate) < today)
    .sort((a, b) => a.dueDate - b.dueDate)
    .slice(0, limit)
    .map((t) => ({ _id: t._id, title: t.title, priority: t.priority, status: t.status, dueDate: istDate(t.dueDate), assignee: t.assignedTo?.personal ? person(t.assignedTo) : undefined }));

// One's working hours per day: attended (check-in to check-out) and
// reported in the DAR. null where there is no record.
export const hoursByDay = ({ dates, attendance, darDays }) => {
  const attended = new Map(attendance.map((a) => [a.date, typeof a.totalMinutes === "number" && a.totalMinutes > 0 ? round1(a.totalMinutes / 60) : null]));
  const reported = new Map(darDays.filter((d) => d.report && d.report.overallStatus !== "Draft").map((d) => [d.date, d.report.totalHours ?? null]));
  return dates.map((date) => ({ date, attended: attended.get(date) ?? null, reported: reported.get(date) ?? null }));
};

// DAR day statuses of several people for one day -> counts.
export const darDayCounts = (statusMap, date) => {
  const counts = { submitted: 0, approved: 0, revision: 0, rejected: 0, missing: 0, due: 0, draft: 0, not_expected: 0 };
  const missing = [];
  for (const [employeeId, days] of statusMap) {
    const day = days.find((d) => d.date === date);
    if (!day) continue;
    counts[day.status] = (counts[day.status] || 0) + 1;
    if (day.status === "missing") missing.push(employeeId);
  }
  return { date, ...counts, missingIds: missing };
};

// Productivity rows from facts (month to date).
export const productivityRows = (people, facts) =>
  people.map((p) => {
    const f = facts.get(idOf(p));
    return {
      employee: person(p),
      tasksDue: f?.tasks?.due ?? 0,
      tasksCompleted: f?.tasks?.completed ?? 0,
      onTimeRate: f?.tasks?.onTimeRate ?? null,
      lateDays: f?.attendance?.noData ? null : f?.attendance?.late ?? null,
      punctualityRate: f?.attendance?.punctualityRate ?? null,
      darSubmissionRate: f?.dar?.submissionRate ?? null,
      darAverageHours: f?.dar?.averageHours ?? null,
    };
  });

const avg = (values) => {
  const known = values.filter((v) => typeof v === "number");
  return known.length ? round1(known.reduce((s, v) => s + v, 0) / known.length) : null;
};

export const productivityByDepartment = (rows) => {
  const groups = new Map();
  for (const row of rows) {
    const key = row.employee.department || "No department";
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }
  return [...groups.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([department, list]) => ({
      department,
      employees: list.length,
      tasksCompleted: list.reduce((s, r) => s + r.tasksCompleted, 0),
      onTimeRate: avg(list.map((r) => r.onTimeRate)),
      punctualityRate: avg(list.map((r) => r.punctualityRate)),
      darSubmissionRate: avg(list.map((r) => r.darSubmissionRate)),
    }));
};

export const reviewCounts = (reviews, { employee }) => {
  const byStatus = {};
  for (const r of reviews) byStatus[r.status] = (byStatus[r.status] || 0) + 1;
  return {
    byStatus,
    open: reviews.filter((r) => OPEN_REVIEWS.includes(r.status)).length,
    // Waiting for the viewer: evaluations of others in their team.
    yourTurn: reviews.filter((r) => ["Self Assessment", "Manager Evaluation"].includes(r.status) && !sameId(r.employee, employee)).length,
  };
};

// --------------------------------------------------
// Loading
// --------------------------------------------------

const taskFields = "title status priority dueDate completedAt assignedTo";
const peopleFields = "employeeId personal.firstName personal.lastName user department company locationId joiningDate employment.lastWorkingDate";

const loadTasks = (filter, { today, withAssignee = false }) => {
  const monthStart = new Date(`${today.slice(0, 7)}-01T00:00:00+05:30`);
  let query = TaskAssignment.find({ ...filter, $or: [{ status: { $in: OPEN_TASK } }, { status: "Completed", completedAt: { $gte: monthStart } }] })
    .select(taskFields)
    .limit(5000);
  if (withAssignee) query = query.populate({ path: "assignedTo", select: "employeeId personal.firstName personal.lastName department user", populate: { path: "user", select: "name" } });
  return query.lean();
};

const mySection = async ({ permissions, employee, user, today, now, loadStatuses }) => {
  const out = {};
  const weekDates = Array.from({ length: 7 }, (_, i) => addDays(today, i - 6));

  if (permissions.includes("task_assignment.read")) {
    const tasks = await loadTasks({ assignedTo: employee._id }, { today });
    const helping = await TaskAssignment.countDocuments({ "helpers.employee": employee._id, status: { $in: OPEN_TASK } });
    out.tasks = { ...taskCounts(tasks, { today }), helping, upcoming: upcomingTasks(tasks, { today }) };
  }

  let darDays = [];
  if (permissions.includes("dar.own.read")) {
    const statuses = await loadStatuses([employee], { from: weekDates[0], to: today, now });
    darDays = statuses.get(idOf(employee)) || [];
    out.dar = {
      today: darDays.find((d) => d.date === today)?.status || null,
      yesterday: darDays.find((d) => d.date === addDays(today, -1))?.status || null,
      week: darDays.map((d) => ({ date: d.date, status: d.status })),
    };
  }

  if (permissions.includes("attendance.own.read") || permissions.includes("dar.own.read")) {
    const attendance = permissions.includes("attendance.own.read")
      ? await Attendance.find({ employee: employee._id, date: { $gte: weekDates[0], $lte: today } }).select("date totalMinutes").lean()
      : [];
    const days = hoursByDay({ dates: weekDates, attendance, darDays });
    out.hours = { days, today: days.at(-1), weekAttended: avg(days.map((d) => d.attended)), weekReported: avg(days.map((d) => d.reported)) };
  }

  if (permissions.includes("help_request.read")) {
    const [asked, helping] = [
      await TeamHelpRequest.countDocuments({ requestedBy: employee._id, status: { $in: OPEN_HELP } }),
      await TeamHelpRequest.countDocuments({ helper: employee._id, status: { $in: OPEN_HELP } }),
    ];
    out.help = { asked, helping, toAnswer: await TeamHelpRequest.countDocuments({ helper: employee._id, status: "Pending Helper" }) };
  }

  if (permissions.includes("performance.own.read")) {
    const open = await PerformanceCycleReview.findOne({ employee: employee._id, status: { $in: OPEN_REVIEWS } }).select("periodKey status").lean();
    out.performance = { open: open ? { _id: open._id, periodKey: open.periodKey, status: open.status, yourTurn: open.status === "Self Assessment" } : null };
  }
  return out;
};

// Widgets for a set of people (team or org).
const groupSection = async ({ level, people, ids, permissions, employee, user, today, now, loadStatuses, loadFacts, perfReport, levels }) => {
  const out = { size: people.length };
  const isOrg = level === "org";

  if (levels.tasks === level) {
    const tasks = await loadTasks(isOrg ? {} : { assignedTo: { $in: ids } }, { today, withAssignee: true });
    out.tasks = { ...taskCounts(tasks, { today }), overdueList: overdueTasks(tasks, { today }), upcoming: upcomingTasks(tasks, { today }) };
  }

  if (levels.dar === level) {
    const yesterday = addDays(today, -1);
    const statuses = await loadStatuses(people, { from: yesterday, to: today, now });
    const y = darDayCounts(statuses, yesterday);
    const names = new Map(people.map((p) => [idOf(p), person(p)]));
    out.dar = {
      yesterday: { ...y, missingIds: undefined, missingPeople: y.missingIds.slice(0, 10).map((id) => names.get(id)) },
      today: { ...darDayCounts(statuses, today), missingIds: undefined },
      awaitingReview: await DailyReport.countDocuments({ ...(isOrg ? {} : { employee: { $in: ids } }), overallStatus: { $in: ["Submitted", "Under Review"] } }),
    };
  }

  if (permissions.includes("help_request.manage") || (isOrg && permissions.includes("help_request.org.read"))) {
    const scope = isOrg ? {} : { $or: [{ requestedBy: { $in: ids } }, { helper: { $in: ids } }] };
    out.help = {
      open: await TeamHelpRequest.countDocuments({ ...scope, status: { $in: OPEN_HELP } }),
      waitingForYou: await TeamHelpRequest.countDocuments({
        status: "Pending Manager",
        $or: isOrg ? [{ manager: user._id }, { manager: null, reviewRequired: true }] : [{ manager: user._id }],
      }),
    };
  }

  // Productivity: month to date, from the records.
  if (levels.tasks === level && levels.dar === level) {
    const facts = await loadFacts(people, { from: `${today.slice(0, 7)}-01`, to: today, now });
    const rows = productivityRows(people, facts);
    out.productivity = { from: `${today.slice(0, 7)}-01`, to: today, departments: productivityByDepartment(rows), rows: rows.slice(0, 500) };
  }

  if (levels.performance === level) {
    const current = periodKeyFor(today, "monthly");
    const reviews = await PerformanceCycleReview.find({ ...(isOrg ? {} : { employee: { $in: ids } }), periodKey: { $in: [current, previousPeriodKey(current)] }, status: { $ne: "Cancelled" } })
      .select("employee status periodKey")
      .lean();
    out.performance = { periods: [previousPeriodKey(current), current], ...reviewCounts(reviews, { employee }) };
    if (isOrg) {
      out.performance.awaitingHr = await PerformanceCycleReview.countDocuments({ status: "HR Review" });
      const report = await perfReport({ period: previousPeriodKey(current) }, { permissions, employee, now, loadFacts });
      out.performance.comparison = { period: report.period, totals: reportTotals(report.rows), departments: byDepartment(report.rows) };
    }
  }

  if (isOrg && permissions.includes("leave.org.read")) {
    out.pending = { leaves: await LeaveRequest.countDocuments({ status: "Pending" }) };
  }
  return out;
};

export const buildWorkDashboard = async ({
  permissions = [],
  employee = null,
  user,
  now = new Date(),
  loadStatuses = loadDayStatuses,
  loadFacts = loadFactsForMany,
  perfReport = buildPerformanceReport,
}) => {
  const today = todayStr(now);
  const levels = {
    tasks: scopeLevel(permissions, TASK_SCOPE),
    dar: scopeLevel(permissions, { org: "dar.org.read", team: "dar.team.read" }),
    performance: scopeLevel(permissions, { org: "performance.hr.manage", team: "performance.team.read" }),
  };
  const result = { today, levels };

  if (employee?._id) result.me = await mySection({ permissions, employee, user, today, now, loadStatuses });

  const wantsTeam = Object.values(levels).includes("team") && employee?._id;
  if (wantsTeam) {
    const ids = (await getSubordinateIds(employee._id)).filter((id) => !sameId(id, employee));
    const people = ids.length ? await Employee.find({ _id: { $in: ids }, employmentStatus: { $in: ACTIVE } }).select(peopleFields).populate("user", "name").lean() : [];
    result.team = await groupSection({ level: "team", people, ids: people.map((p) => p._id), permissions, employee, user, today, now, loadStatuses, loadFacts, perfReport, levels });
  }

  if (Object.values(levels).includes("org")) {
    const people = await Employee.find({ employmentStatus: { $in: ACTIVE } }).select(peopleFields).populate("user", "name").limit(5000).lean();
    result.org = await groupSection({ level: "org", people, ids: null, permissions, employee, user, today, now, loadStatuses, loadFacts, perfReport, levels });
  }
  return result;
};
