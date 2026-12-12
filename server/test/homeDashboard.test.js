// Home dashboard (docs/HOME_DASHBOARD.md): the rules (one day's counts,
// departments, working-day series, important tasks) and the overview and
// calendar handlers with stubbed models: scope by permission, an employee
// gets no organisation numbers. No database.
import { afterEach, beforeEach, describe, mock, test } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import {
  dayCounts,
  departmentRows,
  expectedOn,
  hoursSeries,
  importantTaskCounts,
  lastWorkingDays,
  presentSeries,
} from "../src/modules/dashboard/services/overviewRules.js";
import { calendar, overview } from "../src/modules/dashboard/controllers/dashboard.js";
import { clearOverviewCache } from "../src/modules/dashboard/services/overview.js";
import Attendance from "../src/modules/attendance/models/Attendance.js";
import Holiday from "../src/modules/attendance/models/Holiday.js";
import LeaveRequest from "../src/modules/leave/models/LeaveRequest.js";
import Employee from "../src/modules/employees/models/Employee.js";
import TaskAssignment from "../src/modules/tasks/models/TaskAssignment.js";
import Announcement from "../src/modules/announcements/models/Announcement.js";
import Company from "../src/modules/organization/models/Company.js";
import { DEFAULT_ROLE_PERMISSIONS } from "../src/modules/users/permissionDefaults.js";
import { todayStr } from "../src/shared/utils/time.js";
import { addDays } from "../src/shared/utils/rules.js";

const id = () => new mongoose.Types.ObjectId();
const DAY = "2026-12-08"; // a Tuesday
const istMidnight = (date) => new Date(`${date}T00:00:00+05:30`);

const emp = (department, extra = {}) => ({ _id: id(), department, joiningDate: istMidnight("2025-01-01"), ...extra });

describe("one day's numbers", () => {
  const a = emp("Sales");
  const b = emp("Sales");
  const c = emp("Tech");
  const d = emp("Tech");
  const late = emp("Tech", { joiningDate: istMidnight("2026-12-09") });
  const people = [a, b, c, d, late];
  const records = [
    { employee: a._id, status: "Present", checkInAt: new Date(), isLate: false },
    { employee: b._id, status: "Late", checkInAt: new Date(), isLate: true },
    { employee: c._id, status: "Absent", checkInAt: null },
  ];

  test("on time, late, on leave, not checked in; people who join later aren't expected", () => {
    assert.equal(expectedOn(people, DAY).length, 4);
    assert.deepEqual(dayCounts({ employees: people, records, leaveIds: [d._id], date: DAY, today: "2026-12-10" }), {
      expected: 4,
      present: 2,
      onTime: 1,
      late: 1,
      onLeave: 1,
      notCheckedIn: 1,
      future: false,
      dayKind: "working",
    });
  });

  test("a future day shows only approved leave; a weekly off or holiday records no attendance", () => {
    const future = dayCounts({ employees: people, records: [], leaveIds: [d._id], date: "2026-12-20", today: DAY });
    assert.equal(future.present, null);
    assert.equal(future.notCheckedIn, null);
    assert.equal(future.onLeave, 1);
    assert.equal(future.future, true);
    const off = dayCounts({ employees: people, records, leaveIds: [], date: DAY, today: "2026-12-10", dayKind: "holiday" });
    assert.equal(off.present, null);
    assert.equal(off.dayKind, "holiday");
  });

  test("someone on leave who still checked in counts as present, not on leave", () => {
    const counts = dayCounts({ employees: people, records, leaveIds: [a._id], date: DAY, today: "2026-12-10" });
    assert.equal(counts.onLeave, 0);
    assert.equal(counts.present, 2);
  });

  test("present per department, largest first", () => {
    assert.deepEqual(departmentRows([a, b, c, d], records), [
      { department: "Sales", present: 2, total: 2 },
      { department: "Tech", present: 0, total: 2 },
    ]);
  });
});

describe("series and tasks", () => {
  const workingTueToSat = (date) => ![0, 1].includes(new Date(`${date}T00:00:00Z`).getUTCDay());

  test("the last working days skip offs, oldest first, ending on the day", () => {
    assert.deepEqual(lastWorkingDays(DAY, 3, workingTueToSat), ["2026-12-04", "2026-12-05", "2026-12-08"]);
  });

  test("present per day keeps a place for the office / remote split; hours average the people with worked time", () => {
    const rows = [{ _id: DAY, present: 5, minutes: 960, withMinutes: 2 }];
    assert.deepEqual(presentSeries(["2026-12-05", DAY], rows), [
      { date: "2026-12-05", present: 0, office: null, remote: null },
      { date: DAY, present: 5, office: null, remote: null },
    ]);
    assert.deepEqual(hoursSeries([DAY, "2026-12-05"], rows), [
      { date: DAY, hours: 8 },
      { date: "2026-12-05", hours: null },
    ]);
  });

  test("important: High or Urgent, not completed; due that day, overdue before it", () => {
    const due = istMidnight(DAY);
    const tasks = [
      { priority: "High", status: "Pending", dueDate: due },
      { priority: "Urgent", status: "In Progress", dueDate: new Date(due.getTime() + 5 * 3600e3) },
      { priority: "Medium", status: "Pending", dueDate: due },
      { priority: "High", status: "Completed", dueDate: due },
      { priority: "Urgent", status: "Pending", dueDate: istMidnight("2026-12-01") },
      { priority: "High", status: "Pending", dueDate: due, isActive: false },
    ];
    assert.deepEqual(importantTaskCounts(tasks, DAY), { due: 2, overdue: 1 });
  });
});

// ---------------------------------------------------------------------
// Handlers
// ---------------------------------------------------------------------

const chain = (value) => {
  const q = {
    populate: () => q,
    select: () => q,
    sort: () => q,
    limit: () => q,
    session: () => q,
    lean: () => q,
    distinct: async () => value,
    then: (res, rej) => Promise.resolve(value).then(res, rej),
  };
  return q;
};

const run = (handler, req) =>
  new Promise((resolve) => {
    const res = {
      statusCode: 200,
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(body) {
        resolve({ status: this.statusCode, body });
        return this;
      },
    };
    handler(req, res, (error) => resolve({ status: error.status || 500, body: { message: error.message } }));
  });

describe("overview and calendar", () => {
  const manager = { _id: id(), company: null };
  const report = emp("Sales", { manager: manager._id });
  const other = emp("Tech");
  let employeeFilters;

  beforeEach(() => {
    clearOverviewCache();
    employeeFilters = [];
    mock.method(Employee, "find", (filter) => {
      employeeFilters.push(filter);
      if (filter.manager) return chain((filter.manager.$in || []).some((m) => String(m) === String(manager._id)) ? [{ _id: report._id }] : []);
      if (filter._id?.$in) return chain([report].filter((e) => filter._id.$in.some((x) => String(x) === String(e._id))));
      return chain([report, other]);
    });
    mock.method(Company, "findById", () => chain(null));
    mock.method(Holiday, "find", () => chain([]));
    mock.method(Attendance, "find", () => chain([{ employee: report._id, status: "Present", checkInAt: new Date(), isLate: false }]));
    mock.method(Attendance, "aggregate", async () => []);
    mock.method(LeaveRequest, "find", () => chain([]));
    mock.method(TaskAssignment, "find", () => chain([]));
    mock.method(Announcement, "find", () => chain([]));
  });
  afterEach(() => mock.restoreAll());

  const yesterday = addDays(todayStr(), -1);
  const req = (role, employee, query = {}) => ({ permissions: [...DEFAULT_ROLE_PERMISSIONS[role]], employee, query });

  test("an employee gets no organisation or team numbers (403), for the day and the month", async () => {
    const day = await run(overview, req("employee", { _id: id() }, { date: yesterday }));
    const month = await run(calendar, req("employee", { _id: id() }));
    assert.equal(day.status, 403);
    assert.equal(month.status, 403);
    assert.equal(employeeFilters.length, 0, "no employee list is even loaded");
  });

  test("HR sees the organisation; a manager only their reports", async () => {
    const hr = await run(overview, req("hr", null, { date: yesterday }));
    assert.equal(hr.status, 200);
    assert.equal(hr.body.level, "org");
    assert.equal(hr.body.counts.expected, 2);
    const mgr = await run(overview, req("manager", manager, { date: yesterday }));
    assert.equal(mgr.status, 200);
    assert.equal(mgr.body.level, "team");
    assert.equal(mgr.body.counts.expected, 1);
    assert.deepEqual(mgr.body.departments, [{ department: "Sales", present: 1, total: 1 }]);
  });

  test("a bad date or month is refused", async () => {
    assert.equal((await run(overview, req("hr", null, { date: "2026-13-01" }))).status, 400);
    assert.equal((await run(calendar, req("hr", null, { month: "2026-1" }))).status, 400);
  });

  test("the calendar: scheduled announcements only for those who manage them", async () => {
    const future = new Date(Date.now() + 3 * 24 * 3600e3);
    mock.method(Announcement, "find", () => chain([{ _id: id(), title: "Town hall", status: "Published", publishAt: future, audience: {} }]));
    const month = future.toISOString().slice(0, 7);
    const hr = await run(calendar, req("hr", null, { month }));
    const mgr = await run(calendar, req("manager", manager, { month }));
    assert.equal(hr.status, 200);
    assert.equal(hr.body.announcements.length, 1);
    assert.equal(hr.body.announcements[0].scheduled, true);
    assert.equal(mgr.body.announcements.length, 0);
  });
});
