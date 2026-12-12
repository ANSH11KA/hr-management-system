// Home dashboard, employee version (part D): the month's days, and the role
// test: an employee's dashboard loads and returns only their own data.
// Models are stubbed; every query filter is recorded and checked. No
// database.
import { afterEach, beforeEach, describe, mock, test } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import { myDays } from "../src/modules/dashboard/services/myHome.js";
import { calendar, myHome, overview } from "../src/modules/dashboard/controllers/dashboard.js";
import { makeCalendar } from "../src/modules/attendance/services/workCalendar.js";
import Attendance from "../src/modules/attendance/models/Attendance.js";
import Holiday from "../src/modules/attendance/models/Holiday.js";
import OptionalHolidayChoice from "../src/modules/attendance/models/OptionalHolidayChoice.js";
import LeaveRequest from "../src/modules/leave/models/LeaveRequest.js";
import Employee from "../src/modules/employees/models/Employee.js";
import TaskAssignment from "../src/modules/tasks/models/TaskAssignment.js";
import Announcement from "../src/modules/announcements/models/Announcement.js";
import Company from "../src/modules/organization/models/Company.js";
import Location from "../src/modules/organization/models/Location.js";
import { DEFAULT_ROLE_PERMISSIONS } from "../src/modules/users/permissionDefaults.js";

const id = () => new mongoose.Types.ObjectId();
const ist = (date, time = "00:00:00") => new Date(`${date}T${time}+05:30`);
const MONTH = "2026-11"; // 1 Nov 2026 is a Sunday; a past month whenever this runs

const chain = (value) => {
  const q = {
    populate: () => q,
    select: () => q,
    sort: () => q,
    limit: () => q,
    session: () => q,
    lean: () => q,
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

describe("the month's days", () => {
  const cal = makeCalendar({ holidays: [{ date: "2026-11-04", name: "Founders' Day" }] });

  test("one entry per date: kind, holiday name, own status and times, approved leave, future days", () => {
    const items = [
      { date: "2026-11-02", status: "Late", isLate: true, checkInAt: ist("2026-11-02", "10:05:00"), checkOutAt: ist("2026-11-02", "18:30:00"), workingMinutes: 445, flags: ["left_early"] },
      { date: "2026-11-03", status: "Absent" },
    ];
    const leaveByDate = new Map([["2026-11-20", { leaveType: "Casual Leave", dayType: "HalfDay", halfDaySession: "First" }]]);
    const days = myDays({ month: MONTH, today: "2026-11-10", items, calendar: cal, leaveByDate });

    assert.equal(days.length, 30);
    assert.deepEqual(
      { kind: days[0].kind, status: days[0].status },
      { kind: "weekly_off", status: null },
      "1 Nov is a Sunday"
    );
    assert.equal(days[1].status, "Late");
    assert.equal(days[1].isLate, true);
    assert.equal(days[1].leftEarly, true);
    assert.equal(days[1].workingMinutes, 445);
    assert.equal(days[2].status, "Absent");
    assert.equal(days[2].checkInAt, null);
    assert.deepEqual({ kind: days[3].kind, holiday: days[3].holiday }, { kind: "holiday", holiday: "Founders' Day" });
    assert.equal(days[19].future, true);
    assert.deepEqual(days[19].leave, { leaveType: "Casual Leave", dayType: "HalfDay", halfDaySession: "First" });
    assert.equal(days[9].future, false, "today is not in the future");
  });
});

describe("an employee gets nothing about other people", () => {
  const me = { _id: id(), company: null, locationId: null, joiningDate: ist("2025-01-01"), employmentStatus: "active" };
  const colleague = id();
  let calls;

  // Returns only what the filter asks for, like the database would, and
  // records every filter.
  const own = (filter, rows) => rows.filter((row) => !filter.employee || String(row.employee) === String(filter.employee?.$in?.[0] ?? filter.employee));
  beforeEach(() => {
    calls = [];
    const attendance = [
      { employee: me._id, date: "2026-11-02", status: "Present", checkInAt: ist("2026-11-02", "09:30:00"), checkOutAt: ist("2026-11-02", "18:30:00"), workingMinutes: 480 },
      { employee: colleague, date: "2026-11-03", status: "Present", checkInAt: ist("2026-11-03", "09:30:00") },
    ];
    const leaves = [
      { _id: id(), employee: me._id, status: "Approved", leaveType: "Casual Leave", startDate: ist("2026-11-05"), endDate: ist("2026-11-05"), dayType: "FullDay" },
      { _id: id(), employee: colleague, status: "Approved", leaveType: "Sick Leave", startDate: ist("2026-11-06"), endDate: ist("2026-11-06"), dayType: "FullDay" },
    ];
    mock.method(Attendance, "find", (filter) => {
      calls.push(["Attendance.find", filter]);
      return chain(own(filter, attendance));
    });
    mock.method(Attendance, "aggregate", async (pipeline) => {
      calls.push(["Attendance.aggregate", pipeline]);
      return [];
    });
    mock.method(LeaveRequest, "find", (filter) => {
      calls.push(["LeaveRequest.find", filter]);
      return chain(own(filter, leaves));
    });
    mock.method(TaskAssignment, "find", (filter) => {
      calls.push(["TaskAssignment.find", filter]);
      return chain([{ _id: id(), title: "Close the books", priority: "High", status: "Pending", dueDate: ist("2026-11-10") }]);
    });
    mock.method(TaskAssignment, "countDocuments", async (filter) => {
      calls.push(["TaskAssignment.countDocuments", filter]);
      return 2;
    });
    mock.method(Announcement, "find", (filter) => {
      calls.push(["Announcement.find", filter]);
      return chain([{ _id: id(), title: "Office move", status: "Published", publishAt: null, publishedAt: ist("2026-11-09", "11:00:00"), audience: {} }]);
    });
    mock.method(Holiday, "find", (filter) => {
      calls.push(["Holiday.find", filter]);
      return chain([{ _id: id(), date: "2026-11-04", name: "Founders' Day", company: null }]);
    });
    mock.method(OptionalHolidayChoice, "find", (filter) => {
      calls.push(["OptionalHolidayChoice.find", filter]);
      return chain([]);
    });
    mock.method(Company, "findById", () => chain(null));
    mock.method(Location, "find", () => chain([]));
    for (const name of ["find", "findOne", "findById", "countDocuments", "aggregate", "distinct"]) {
      mock.method(Employee, name, (...args) => {
        calls.push([`Employee.${name}`, args[0]]);
        return chain([]);
      });
    }
  });
  afterEach(() => mock.restoreAll());

  const req = (role, employee, query = {}) => ({ permissions: [...DEFAULT_ROLE_PERMISSIONS[role]], employee, query });
  const same = (value) => String(value?.$in?.length === 1 ? value.$in[0] : value) === String(me._id);

  test("the employee's month: own attendance, leave, important tasks, holidays and announcements", async () => {
    const out = await run(myHome, req("employee", me, { month: MONTH }));
    assert.equal(out.status, 200, out.body.message);
    const body = out.body;
    assert.equal(body.level, "self");
    assert.equal(body.days.length, 30);
    const day = (n) => body.days[n - 1];
    assert.equal(day(2).status, "Present");
    assert.equal(day(2).workingMinutes, 480);
    assert.notEqual(day(3).status, "Present", "a colleague's day isn't mine");
    assert.equal(day(3).checkInAt, null);
    assert.equal(day(4).holiday, "Founders' Day");
    assert.equal(day(5).leave.leaveType, "Casual Leave");
    assert.equal(day(6).leave, null, "a colleague's leave isn't mine");
    assert.equal(body.summary.Present, 1);
    assert.deepEqual(body.holidays.map((h) => h.date), ["2026-11-04"]);
    assert.deepEqual(body.announcements.map((a) => a.title), ["Office move"]);
    assert.deepEqual(body.tasks.map((t) => t.title), ["Close the books"]);
    assert.equal(body.overdueTasks, 2);
  });

  test("every query is limited to the employee; no list of people is loaded; nothing about others comes back", async () => {
    const out = await run(myHome, req("employee", me, { month: MONTH }));
    assert.equal(out.status, 200, out.body.message);

    assert.deepEqual(calls.filter(([name]) => name.startsWith("Employee.")), [], "no employee list is loaded");
    assert.deepEqual(calls.filter(([name]) => name === "Attendance.aggregate"), [], "no counts across people");
    for (const [name, filter] of calls) {
      if (name === "Attendance.find" || name === "LeaveRequest.find" || name === "OptionalHolidayChoice.find") {
        assert.ok(same(filter.employee), `${name} is limited to the employee: ${JSON.stringify(filter)}`);
      }
      if (name.startsWith("TaskAssignment.")) assert.ok(same(filter.assignedTo), `${name} is limited to own tasks`);
    }
    assert.ok(calls.some(([name]) => name === "TaskAssignment.find"));

    const text = JSON.stringify(out.body);
    assert.ok(!text.includes(String(colleague)), "the colleague's id never appears");
    for (const key of ["counts", "departments", "presentByDate", "presentByDay", "hoursByDay", "assignee", "expected"]) {
      assert.ok(!text.includes(`"${key}"`), `no ${key}`);
    }
  });

  test("the organisation and team dashboards stay closed to an employee (403)", async () => {
    assert.equal((await run(overview, req("employee", me))).status, 403);
    assert.equal((await run(calendar, req("employee", me))).status, 403);
  });

  test("without attendance.own.read, or without an employee profile: 403 and nothing loaded", async () => {
    const noOwn = req("employee", me, { month: MONTH });
    noOwn.permissions = noOwn.permissions.filter((code) => code !== "attendance.own.read");
    assert.equal((await run(myHome, noOwn)).status, 403);
    assert.equal((await run(myHome, req("hr", null, { month: MONTH }))).status, 403);
    assert.deepEqual(calls, []);
  });

  test("without a task read code there are no tasks; a bad month is refused", async () => {
    const noTasks = req("employee", me, { month: MONTH });
    noTasks.permissions = noTasks.permissions.filter((code) => !code.startsWith("task_assignment."));
    const out = await run(myHome, noTasks);
    assert.equal(out.status, 200);
    assert.equal(out.body.tasks, null);
    assert.equal(out.body.overdueTasks, null);
    assert.ok(!calls.some(([name]) => name.startsWith("TaskAssignment.")));
    assert.equal((await run(myHome, req("employee", me, { month: "2026-13" }))).status, 400);
  });
});
