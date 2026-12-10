// The reminder jobs' database work must not grow with the number of
// employees: holders of a permission are confirmed in a fixed number of
// queries, and reminders are stored in a fixed number of queries
// (notifyManyOnce). Models are stubbed; every call is counted.
import { afterEach, beforeEach, describe, mock, test } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import User from "../src/modules/users/models/User.js";
import Role from "../src/modules/users/models/Role.js";
import Permission from "../src/modules/users/models/Permission.js";
import Employee from "../src/modules/employees/models/Employee.js";
import TaskAssignment from "../src/modules/tasks/models/TaskAssignment.js";
import LeaveRequest from "../src/modules/leave/models/LeaveRequest.js";
import DailyReport from "../src/modules/daily-reports/models/DailyReport.js";
import Company from "../src/modules/organization/models/Company.js";
import Location from "../src/modules/organization/models/Location.js";
import Holiday from "../src/modules/attendance/models/Holiday.js";
import OptionalHolidayChoice from "../src/modules/attendance/models/OptionalHolidayChoice.js";
import Notification from "../src/modules/notifications/models/Notification.js";
import { channels, notifyManyOnce } from "../src/modules/notifications/services/notify.js";
import { findUsersWithPermission, getUserPermissionCodes, resolvePermissionCodes } from "../src/modules/users/services/permissionService.js";
import { darReminders, taskDeadlines } from "../src/modules/notifications/jobs/reminderJobs.js";

const oid = () => new mongoose.Types.ObjectId();
const chain = (value) => {
  const q = {};
  for (const m of ["select", "populate", "sort", "limit", "lean", "session"]) q[m] = () => q;
  q.then = (resolve, reject) => Promise.resolve(value).then(resolve, reject);
  return q;
};

afterEach(() => mock.restoreAll());

describe("permission codes from loaded documents", () => {
  const perm = (code) => ({ _id: oid(), code });
  const [create, read, extra] = [perm("dar.create"), perm("dar.read"), perm("payroll.manage")];
  const employeeRole = { _id: oid(), code: "employee", isActive: true, permissions: [{ code: "dar.create" }, { code: "dar.read" }] };
  const offRole = { _id: oid(), code: "auditor", isActive: false, permissions: [{ code: "payroll.manage" }] };
  const codeById = new Map([create, read, extra].map((p) => [String(p._id), p.code]));

  test("roles by id or by the legacy role code; switched-off roles grant nothing; direct grants add, denials win", () => {
    const user = { role: "employee", roles: [offRole._id], directPermissions: [extra._id], deniedPermissions: [read._id] };
    assert.deepEqual(resolvePermissionCodes(user, [employeeRole, offRole], codeById).sort(), ["dar.create", "payroll.manage"]);
  });

  test("a legacy role with no Role document gets its defaults; with a switched-off document, nothing", () => {
    assert.ok(resolvePermissionCodes({ role: "employee" }, [], codeById).includes("dar.create"));
    assert.deepEqual(resolvePermissionCodes({ role: "employee" }, [{ ...employeeRole, isActive: false }], codeById), []);
  });

  test("other users' roles in the list are ignored", () => {
    assert.deepEqual(resolvePermissionCodes({ role: "manager", roles: [] }, [offRole, { ...employeeRole, code: "x" }], codeById).includes("dar.create"), true, "manager defaults: no Role document for manager here");
    assert.deepEqual(resolvePermissionCodes({ role: null, roles: [] }, [employeeRole], codeById), []);
  });

  test("getUserPermissionCodes: the same rule, two queries for a loaded user", async () => {
    let calls = 0;
    mock.method(Role, "aggregate", async () => {
      calls += 1;
      return [employeeRole];
    });
    mock.method(Permission, "find", () => {
      calls += 1;
      return chain([extra]);
    });
    const codes = await getUserPermissionCodes(null, { user: { role: "employee", roles: [], directPermissions: [extra._id] } });
    assert.deepEqual(codes.sort(), ["dar.create", "dar.read", "payroll.manage"]);
    assert.equal(calls, 2);
  });
});

describe("holders of a permission: a fixed number of queries", () => {
  const permission = { _id: oid(), code: "dar.create" };
  const role = { _id: oid(), code: "employee", isActive: true, permissions: [{ code: "dar.create" }] };
  let calls;
  const stub = (users) => {
    calls = 0;
    const count = (value) => {
      calls += 1;
      return value;
    };
    mock.method(Permission, "findOne", () => count(chain(permission)));
    mock.method(Role, "find", () => count(chain([{ _id: role._id, code: role.code, isActive: true }])));
    mock.method(User, "find", () => count(chain(users)));
    mock.method(Role, "aggregate", async (pipeline) => {
      count(null);
      const ids = (pipeline[0].$match.$or.find((x) => x._id)?._id.$in || []).map(String);
      assert.ok(pipeline[0].$match.$or.find((x) => x._id)?._id.$in.every((id) => id instanceof mongoose.Types.ObjectId), "role ids stay ObjectIds (no casting in an aggregate)");
      return ids.includes(String(role._id)) ? [role] : [];
    });
    mock.method(Permission, "find", () => count(chain([permission])));
  };
  const usersOf = (n) =>
    Array.from({ length: n }, (_, i) => ({ _id: oid(), role: "employee", roles: [role._id], deniedPermissions: i === 0 ? [permission._id] : [] }));

  test("the same queries for 3 or 300 holders; a denial still removes one", async () => {
    stub(usersOf(3));
    const few = await findUsersWithPermission("dar.create");
    const fewCalls = calls;
    stub(usersOf(300));
    const many = await findUsersWithPermission("dar.create", { limit: 1000 });
    assert.equal(few.length, 2);
    assert.equal(many.length, 299);
    assert.equal(calls, fewCalls, `queries: ${fewCalls} for 3 holders, ${calls} for 300`);
    assert.ok(calls <= 5, `at most 5 queries, got ${calls}`);
  });
});

describe("notifyManyOnce", () => {
  beforeEach(() => {
    channels.external.length = 0;
  });
  afterEach(() => {
    channels.external.length = 0;
  });
  const item = (recipient, key) => ({ recipientRole: "user", recipient, type: "DAR_REMINDER_DUE", title: "t", message: "m", dedupeKey: key });

  test("one find and one insert for any number; stored ones are skipped; other channels once with the new ones", async () => {
    const [a, b] = [oid(), oid()];
    let finds = 0;
    let inserts = 0;
    mock.method(Notification, "find", () => {
      finds += 1;
      return chain([{ recipient: a, dedupeKey: "k1" }]);
    });
    mock.method(Notification, "insertMany", async (docs) => {
      inserts += 1;
      return docs;
    });
    const delivered = [];
    channels.external.push(async (stored) => delivered.push(stored.length));
    const list = [item(a, "k1"), item(a, "k2"), item(b, "k1"), item(b, "k1")];
    const created = await notifyManyOnce(list);
    assert.deepEqual(created.map((n) => `${n.recipient === a ? "a" : "b"}:${n.dedupeKey}`), ["a:k2", "b:k1"]);
    assert.deepEqual([finds, inserts], [1, 1]);
    assert.deepEqual(delivered, [2]);
  });

  test("a copy stored meanwhile by another run is skipped (duplicate key), not an error", async () => {
    const a = oid();
    mock.method(Notification, "find", (filter) => (filter._id ? chain([{ _id: filter._id.$in[1], recipient: a, dedupeKey: "k2" }]) : chain([])));
    mock.method(Notification, "insertMany", async () => {
      throw Object.assign(new Error("E11000 duplicate key"), { writeErrors: [{ code: 11000 }] });
    });
    const created = await notifyManyOnce([item(a, "k1"), item(a, "k2")]);
    assert.deepEqual(created.map((n) => n.dedupeKey), ["k2"]);
  });

  test("any other insert error is thrown; an item without a key is refused", async () => {
    mock.method(Notification, "find", () => chain([]));
    mock.method(Notification, "insertMany", async () => {
      throw Object.assign(new Error("validation failed"), { writeErrors: [{ code: 121 }] });
    });
    await assert.rejects(notifyManyOnce([item(oid(), "k1")]), /validation failed/);
    await assert.rejects(notifyManyOnce([{ recipient: oid(), type: "X" }]), /dedupeKey/);
  });
});

describe("the jobs' query count does not grow with employees", () => {
  const permission = { _id: oid(), code: "dar.create" };
  const role = { _id: oid(), code: "employee", isActive: true, permissions: [{ code: "dar.create" }] };
  const now = new Date("2026-12-08T04:00:00Z"); // 09:30 IST on Tuesday 8 December; yesterday a Monday

  const world = (n) => {
    const users = Array.from({ length: n }, () => ({ _id: oid(), role: "employee", roles: [role._id], isActive: true }));
    const employees = users.map((u, i) => ({ _id: oid(), user: { _id: u._id, isActive: true }, company: null, locationId: null, joiningDate: new Date("2025-01-01"), employeeId: `E${i}` }));
    const tasks = employees.map((e, i) => ({ _id: oid(), title: `T${i}`, status: "Pending", dueDate: new Date("2026-12-08T00:00:00+05:30"), assignedTo: e._id, helpers: [] }));
    return { users, employees, tasks };
  };

  const countCalls = (w) => {
    const calls = {};
    const hit = (name, value) => {
      calls[name] = (calls[name] || 0) + 1;
      return value;
    };
    mock.method(Permission, "findOne", () => hit("Permission.findOne", chain(permission)));
    mock.method(Role, "find", () => hit("Role.find", chain([{ _id: role._id, code: role.code, isActive: true }])));
    mock.method(Role, "aggregate", async () => hit("Role.aggregate", [role]));
    mock.method(Permission, "find", () => hit("Permission.find", chain([])));
    mock.method(User, "find", () => hit("User.find", chain(w.users)));
    mock.method(Employee, "find", () => hit("Employee.find", chain(w.employees)));
    mock.method(TaskAssignment, "find", () => hit("TaskAssignment.find", chain(w.tasks)));
    mock.method(LeaveRequest, "find", () => hit("LeaveRequest.find", chain([])));
    mock.method(DailyReport, "find", () => hit("DailyReport.find", chain([])));
    mock.method(Company, "find", () => hit("Company.find", chain([])));
    mock.method(Company, "findById", () => hit("Company.findById", chain(null)));
    mock.method(Location, "find", () => hit("Location.find", chain([])));
    mock.method(Holiday, "find", () => hit("Holiday.find", chain([])));
    mock.method(OptionalHolidayChoice, "find", () => hit("OptionalHolidayChoice.find", chain([])));
    mock.method(Notification, "find", () => hit("Notification.find", chain([])));
    mock.method(Notification, "insertMany", async (docs) => hit("Notification.insertMany", docs));
    mock.method(Notification, "findOneAndUpdate", async () => hit("Notification.findOneAndUpdate (one per reminder: not expected)", null));
    return calls;
  };
  const total = (calls) => Object.values(calls).reduce((a, b) => a + b, 0);

  for (const [name, run] of [
    ["dar-reminders", () => darReminders({ now })],
    ["task-deadlines", () => taskDeadlines({ now })],
  ]) {
    test(`${name}: the same queries for 5 and 500 employees`, async () => {
      const small = countCalls(world(5));
      const a = await run();
      mock.restoreAll();
      const large = countCalls(world(500));
      const b = await run();
      assert.equal(a.sent, 5, `${name} sends to all 5: ${JSON.stringify(a)}`);
      assert.equal(b.sent, 500, `${name} sends to all 500: ${JSON.stringify(b)}`);
      assert.deepEqual(large, small, `queries for 5: ${JSON.stringify(small)}; for 500: ${JSON.stringify(large)}`);
      assert.ok(total(large) <= 12, `${name}: ${total(large)} queries in all`);
    });
  }
});
