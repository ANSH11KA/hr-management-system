// Work dashboard: summaries, and that each section follows permissions
// and scope (own / team without oneself / organisation).
import { afterEach, describe, mock, test } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import {
  buildWorkDashboard,
  darDayCounts,
  hoursByDay,
  overdueTasks,
  productivityByDepartment,
  productivityRows,
  reviewCounts,
  taskCounts,
  upcomingTasks,
} from "../src/modules/dashboard/services/workDashboard.js";
import Employee from "../src/modules/employees/models/Employee.js";
import Attendance from "../src/modules/attendance/models/Attendance.js";
import TaskAssignment from "../src/modules/tasks/models/TaskAssignment.js";
import TeamHelpRequest from "../src/modules/tasks/models/TeamHelpRequest.js";
import DailyReport from "../src/modules/daily-reports/models/DailyReport.js";
import LeaveRequest from "../src/modules/leave/models/LeaveRequest.js";
import PerformanceCycleReview from "../src/modules/performance/models/PerformanceCycleReview.js";
import { DEFAULT_ROLE_PERMISSIONS } from "../src/modules/users/permissionDefaults.js";

const id = () => new mongoose.Types.ObjectId();
const due = (day) => new Date(`${day}T00:00:00Z`);
const TODAY = "2026-12-07";
const NOW = new Date("2026-12-07T10:00:00+05:30");

describe("summaries", () => {
  const tasks = [
    { _id: id(), title: "A", status: "Pending", dueDate: due("2026-12-01") },
    { _id: id(), title: "B", status: "In Progress", dueDate: due("2026-12-09") },
    { _id: id(), title: "C", status: "On Hold", dueDate: due("2026-12-30") },
    { _id: id(), title: "D", status: "Completed", dueDate: due("2026-12-03"), completedAt: new Date("2026-12-03T17:00:00+05:30") },
    { _id: id(), title: "E", status: "Completed", dueDate: due("2026-12-02"), completedAt: new Date("2026-12-04T10:00:00+05:30") },
    { _id: id(), title: "F", status: "Completed", dueDate: due("2026-11-20"), completedAt: new Date("2026-11-20T10:00:00+05:30") },
  ];

  test("task counts: open, overdue, completed this month and on time", () => {
    assert.deepEqual(taskCounts(tasks, { today: TODAY }), {
      pending: 1,
      inProgress: 1,
      onHold: 1,
      open: 3,
      overdue: 1,
      completedThisMonth: 2,
      completedOnTimeThisMonth: 1,
      onTimeRate: 50,
    });
    assert.equal(taskCounts([], { today: TODAY }).onTimeRate, null);
  });

  test("upcoming within a week, overdue oldest first", () => {
    assert.deepEqual(upcomingTasks(tasks, { today: TODAY }).map((t) => t.title), ["B"]);
    assert.deepEqual(overdueTasks(tasks, { today: TODAY }).map((t) => t.title), ["A"]);
  });

  test("hours per day: attended and reported, no data as null", () => {
    const days = hoursByDay({
      dates: ["2026-12-05", "2026-12-06", "2026-12-07"],
      attendance: [{ date: "2026-12-05", totalMinutes: 510 }, { date: "2026-12-07", totalMinutes: 0 }],
      darDays: [{ date: "2026-12-05", report: { overallStatus: "Approved", totalHours: 8 } }, { date: "2026-12-06", report: { overallStatus: "Draft", totalHours: 3 } }],
    });
    assert.deepEqual(days, [
      { date: "2026-12-05", attended: 8.5, reported: 8 },
      { date: "2026-12-06", attended: null, reported: null },
      { date: "2026-12-07", attended: null, reported: null },
    ]);
  });

  test("DAR counts for a day", () => {
    const map = new Map([
      ["a", [{ date: "2026-12-06", status: "submitted" }]],
      ["b", [{ date: "2026-12-06", status: "missing" }]],
      ["c", [{ date: "2026-12-06", status: "not_expected" }]],
    ]);
    const counts = darDayCounts(map, "2026-12-06");
    assert.equal(counts.submitted, 1);
    assert.equal(counts.missing, 1);
    assert.deepEqual(counts.missingIds, ["b"]);
  });

  test("productivity keeps no data out of averages", () => {
    const a = { _id: id(), department: "Billing", personal: { firstName: "A" } };
    const b = { _id: id(), department: "Billing", personal: { firstName: "B" } };
    const facts = new Map([
      [String(a._id), { tasks: { due: 2, completed: 2, onTimeRate: 100 }, attendance: { late: 1, punctualityRate: 90 }, dar: { submissionRate: 80 } }],
      [String(b._id), { tasks: { due: 0, completed: 0, onTimeRate: null }, attendance: { noData: true, punctualityRate: null }, dar: { submissionRate: null } }],
    ]);
    const rows = productivityRows([a, b], facts);
    assert.equal(rows[1].lateDays, null);
    assert.deepEqual(productivityByDepartment(rows), [{ department: "Billing", employees: 2, tasksCompleted: 2, onTimeRate: 100, punctualityRate: 90, darSubmissionRate: 80 }]);
  });

  test("reviews waiting for the viewer exclude their own", () => {
    const me = id();
    const counts = reviewCounts(
      [
        { employee: id(), status: "Manager Evaluation" },
        { employee: me, status: "Self Assessment" },
        { employee: id(), status: "Completed" },
      ],
      { employee: { _id: me } }
    );
    assert.equal(counts.yourTurn, 1);
    assert.equal(counts.open, 2);
  });
});

describe("building by scope", () => {
  afterEach(() => mock.restoreAll());
  const chain = (value) => {
    const q = { select: () => q, populate: () => q, sort: () => q, limit: () => q, lean: () => q, then: (ok, ko) => Promise.resolve(value).then(ok, ko) };
    return q;
  };

  const stubAll = ({ reports = [] } = {}) => {
    const taskFilters = [];
    mock.method(Employee, "find", (filter) => {
      if (filter.manager) return chain(filter.manager.$in.some((m) => reports.length && String(m) !== String(reports[0])) ? reports.map((_id) => ({ _id })) : []);
      return chain((filter._id?.$in || reports).map((_id) => ({ _id, personal: { firstName: "R" }, department: "Billing" })));
    });
    mock.method(TaskAssignment, "find", (filter) => {
      taskFilters.push(filter);
      return chain([]);
    });
    mock.method(TaskAssignment, "countDocuments", async () => 0);
    mock.method(Attendance, "find", () => chain([]));
    mock.method(TeamHelpRequest, "countDocuments", async () => 0);
    mock.method(DailyReport, "countDocuments", async () => 0);
    mock.method(LeaveRequest, "countDocuments", async () => 0);
    mock.method(PerformanceCycleReview, "find", () => chain([]));
    mock.method(PerformanceCycleReview, "findOne", () => chain(null));
    mock.method(PerformanceCycleReview, "countDocuments", async () => 0);
    return taskFilters;
  };
  const deps = {
    now: NOW,
    loadStatuses: async (people) => new Map(people.map((p) => [String(p._id), []])),
    loadFacts: async (people) => new Map(people.map((p) => [String(p._id), null])),
    perfReport: async () => ({ period: "2026-11", rows: [] }),
  };

  test("an employee gets only their own section", async () => {
    stubAll();
    const me = { _id: id() };
    const out = await buildWorkDashboard({ permissions: [...DEFAULT_ROLE_PERMISSIONS.employee], employee: me, user: { _id: id() }, ...deps });
    assert.ok(out.me.tasks);
    assert.ok(out.me.dar);
    assert.ok(out.me.hours);
    assert.equal(out.team, undefined);
    assert.equal(out.org, undefined);
  });

  test("a manager's team section covers the reports, not themselves", async () => {
    const report = id();
    const filters = stubAll({ reports: [report] });
    const me = { _id: id() };
    const out = await buildWorkDashboard({ permissions: [...DEFAULT_ROLE_PERMISSIONS.manager], employee: me, user: { _id: id() }, ...deps });
    assert.equal(out.team.size, 1);
    const teamFilter = filters.find((f) => f.assignedTo?.$in);
    assert.deepEqual(teamFilter.assignedTo.$in.map(String), [String(report)]);
    assert.ok(out.team.productivity);
    assert.equal(out.org, undefined);
  });

  test("HR without an employee profile gets the organisation section only", async () => {
    stubAll({ reports: [id()] });
    const out = await buildWorkDashboard({ permissions: [...DEFAULT_ROLE_PERMISSIONS.hr], employee: null, user: { _id: id() }, ...deps });
    assert.equal(out.me, undefined);
    assert.equal(out.team, undefined);
    assert.ok(out.org.tasks);
    assert.ok(out.org.performance.comparison);
    assert.equal(out.levels.tasks, "org");
  });
});
