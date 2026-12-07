// Task assignments: who may create, assign, see and review them, by
// permission and scope (tasks/services/taskAssignmentRules.js and the
// controller). Models are stubbed.
import { afterEach, describe, mock, test } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import {
  assertCanDeactivateTask,
  assertCanReviewTask,
  checkAssignee,
  isSelfAssignment,
  visibleTasksFilter,
} from "../src/modules/tasks/services/taskAssignmentRules.js";
import { createAssignment, listAssignments } from "../src/modules/tasks/controllers/taskAssignment.js";
import TaskAssignment from "../src/modules/tasks/models/TaskAssignment.js";
import Employee from "../src/modules/employees/models/Employee.js";
import { DEFAULT_ROLE_PERMISSIONS } from "../src/modules/users/permissionDefaults.js";

const id = () => new mongoose.Types.ObjectId();

const chain = (value) => {
  const q = {
    populate: () => q,
    select: () => q,
    sort: () => q,
    lean: () => q,
    session: () => q,
    then: (res, rej) => Promise.resolve(value).then(res, rej),
  };
  return q;
};

// Runs a wrapped controller; resolves with { status, body } or the error.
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
    handler(req, res, (error) => resolve({ status: error.status || 500, body: { message: error.message }, error }));
  });

const DUE = "2026-12-31";

describe("task assignment rules", () => {
  const me = id();
  const report = id();
  const stranger = id();
  const active = (_id) => ({ _id, employmentStatus: "active" });

  test("self-assignment: no assignee or one's own profile", () => {
    assert.equal(isSelfAssignment(undefined, me), true);
    assert.equal(isSelfAssignment("", me), true);
    assert.equal(isSelfAssignment(String(me), me), true);
    assert.equal(isSelfAssignment(String(report), me), false);
  });

  test("assigning to someone else needs them in scope", () => {
    assert.deepEqual(checkAssignee({ level: "org", me, target: active(stranger) }), { isSelfAssigned: false });
    assert.deepEqual(checkAssignee({ level: "team", me, target: active(report), reportIds: [report] }), { isSelfAssigned: false });
    assert.throws(() => checkAssignee({ level: "team", me, target: active(stranger), reportIds: [report] }), /only to your team members/);
    assert.throws(() => checkAssignee({ level: "own", me, target: active(report) }), /only to yourself/);
    assert.deepEqual(checkAssignee({ level: "own", me, target: active(me) }), { isSelfAssigned: true });
  });

  test("only active or probation employees get tasks", () => {
    assert.throws(() => checkAssignee({ level: "org", me, target: { _id: stranger, employmentStatus: "exited" } }), (e) => e.status === 404);
    assert.throws(() => checkAssignee({ level: "org", me, target: null }), (e) => e.status === 404);
  });

  test("visibility: org everything, else scope plus tasks one helps on", () => {
    assert.deepEqual(visibleTasksFilter({ employeeIds: null, employee: { _id: me } }), {});
    assert.deepEqual(visibleTasksFilter({ employeeIds: [me, report], employee: { _id: me } }), {
      $or: [{ assignedTo: { $in: [me, report] } }, { "helpers.employee": me }],
    });
    assert.deepEqual(visibleTasksFilter({ employeeIds: [], employee: null }), { $or: [{ assignedTo: { $in: [] } }] });
  });

  test("review remarks: in scope, never on one's own task", () => {
    const employee = { _id: me };
    assert.doesNotThrow(() => assertCanReviewTask({ employeeIds: [me, report], employee, assignment: { assignedTo: report } }));
    assert.throws(() => assertCanReviewTask({ employeeIds: [me, report], employee, assignment: { assignedTo: me } }), /own task/);
    assert.throws(() => assertCanReviewTask({ employeeIds: [me], employee, assignment: { assignedTo: stranger } }), (e) => e.status === 403);
    assert.doesNotThrow(() => assertCanReviewTask({ employeeIds: null, employee: null, assignment: { assignedTo: stranger } }));
  });

  test("deactivating one's own task only if one created it", () => {
    const user = { _id: id() };
    const employee = { _id: me };
    assert.throws(() => assertCanDeactivateTask({ employeeIds: [me], employee, user, assignment: { assignedTo: me, assignedBy: id() } }), /someone else assigned/);
    assert.doesNotThrow(() => assertCanDeactivateTask({ employeeIds: [me], employee, user, assignment: { assignedTo: me, assignedBy: user._id } }));
    assert.doesNotThrow(() => assertCanDeactivateTask({ employeeIds: [me, report], employee, user, assignment: { assignedTo: report, assignedBy: id() } }));
  });

  test("default roles: employees self-assign, managers assign to the team, HR anyone", () => {
    const { employee, manager, hr } = DEFAULT_ROLE_PERMISSIONS;
    assert.ok(employee.includes("task_assignment.create") && !employee.includes("task_assignment.review"));
    assert.ok(manager.includes("task_assignment.team.read") && manager.includes("task_assignment.review"));
    assert.ok(hr.includes("task_assignment.org.read"));
  });
});

describe("task assignment controller", () => {
  afterEach(() => mock.restoreAll());

  const me = { _id: id(), employmentStatus: "active" };
  const report = { _id: id(), employmentStatus: "probation" };
  const user = { _id: id() };

  const stubCreate = () => {
    const created = [];
    mock.method(TaskAssignment, "create", async (doc) => {
      created.push(doc);
      return { _id: id(), ...doc };
    });
    mock.method(TaskAssignment, "findById", () => chain({ title: "x" }));
    return created;
  };

  const stubReports = (reports) =>
    mock.method(Employee, "find", (filter) => chain(filter.manager.$in.some((m) => String(m) === String(me._id)) ? reports : []));

  test("an employee self-assigns (no assignee needed)", async () => {
    const created = stubCreate();
    const out = await run(createAssignment, {
      body: { title: "Write notes", dueDate: DUE },
      user,
      employee: me,
      permissions: DEFAULT_ROLE_PERMISSIONS.employee,
    });
    assert.equal(out.status, 201);
    assert.equal(created[0].isSelfAssigned, true);
    assert.equal(String(created[0].assignedTo), String(me._id));
  });

  test("an employee can't assign to someone else", async () => {
    stubCreate();
    mock.method(Employee, "findById", async () => report);
    const out = await run(createAssignment, {
      body: { title: "Help me", dueDate: DUE, assignedTo: String(report._id) },
      user,
      employee: me,
      permissions: DEFAULT_ROLE_PERMISSIONS.employee,
    });
    assert.equal(out.status, 403);
    assert.match(out.body.message, /only to yourself/);
  });

  test("a manager assigns to a report, not to someone outside the team", async () => {
    const created = stubCreate();
    stubReports([{ _id: report._id }]);
    const stranger = { _id: id(), employmentStatus: "active" };
    mock.method(Employee, "findById", async (value) => (String(value) === String(report._id) ? report : stranger));

    const ok = await run(createAssignment, {
      body: { title: "Prepare deck", dueDate: DUE, assignedTo: String(report._id), priority: "High" },
      user,
      employee: me,
      permissions: DEFAULT_ROLE_PERMISSIONS.manager,
    });
    assert.equal(ok.status, 201);
    assert.equal(created[0].isSelfAssigned, false);
    assert.equal(created[0].priority, "High");

    const no = await run(createAssignment, {
      body: { title: "Prepare deck", dueDate: DUE, assignedTo: String(stranger._id) },
      user,
      employee: me,
      permissions: DEFAULT_ROLE_PERMISSIONS.manager,
    });
    assert.equal(no.status, 403);
    assert.match(no.body.message, /team members/);
  });

  test("HR without an employee profile assigns to anyone", async () => {
    const created = stubCreate();
    mock.method(Employee, "findById", async () => report);
    const out = await run(createAssignment, {
      body: { title: "Audit", dueDate: DUE, assignedTo: String(report._id) },
      user,
      employee: null,
      permissions: DEFAULT_ROLE_PERMISSIONS.hr,
    });
    assert.equal(out.status, 201);
    assert.equal(created[0].isSelfAssigned, false);
  });

  test("validation: title, deadline and priority", async () => {
    stubCreate();
    const base = { user, employee: me, permissions: DEFAULT_ROLE_PERMISSIONS.employee };
    assert.equal((await run(createAssignment, { ...base, body: { dueDate: DUE } })).status, 400);
    assert.equal((await run(createAssignment, { ...base, body: { title: "x" } })).status, 400);
    assert.equal((await run(createAssignment, { ...base, body: { title: "x", dueDate: DUE, priority: "Critical" } })).status, 400);
  });

  test("listing uses the scope: employee own and helping, manager own and team, HR all", async () => {
    const filters = [];
    mock.method(TaskAssignment, "find", (filter) => {
      filters.push(filter);
      return chain([]);
    });
    stubReports([{ _id: report._id }]);

    await run(listAssignments, { query: {}, user, employee: me, permissions: DEFAULT_ROLE_PERMISSIONS.employee });
    await run(listAssignments, { query: {}, user, employee: me, permissions: DEFAULT_ROLE_PERMISSIONS.manager });
    await run(listAssignments, { query: {}, user, employee: null, permissions: DEFAULT_ROLE_PERMISSIONS.hr });

    assert.deepEqual(filters[0].$or[0].assignedTo.$in.map(String), [String(me._id)]);
    assert.equal(String(filters[0].$or[1]["helpers.employee"]), String(me._id));
    assert.deepEqual(filters[1].$or[0].assignedTo.$in.map(String).sort(), [me._id, report._id].map(String).sort());
    assert.equal(filters[2].$or, undefined);
    assert.equal(filters[2].isActive, true);
  });
});
