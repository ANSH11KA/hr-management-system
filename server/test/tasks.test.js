// Task assignments: who may create, assign, see and review them, by
// permission and scope (tasks/services/taskAssignmentRules.js and the
// controller). Models are stubbed.
import { afterEach, beforeEach, describe, mock, test } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import {
  assertCanDeactivateTask,
  assertCanEdit,
  assertCanReopen,
  assertCanReviewTask,
  assignedByKindFor,
  checkAssignee,
  checkStatusChange,
  checkTaskDates,
  isSelfAssignment,
  assertCanAddHelper,
  assertCanRemoveHelper,
  isOverdue,
  pageOf,
  planProgressUpdate,
  taskListFilter,
  visibleTasksFilter,
} from "../src/modules/tasks/services/taskAssignmentRules.js";
import {
  createAssignment,
  editAssignment,
  listAssignments,
  addHelper,
  reopenAssignment,
  updateProgress,
} from "../src/modules/tasks/controllers/taskAssignment.js";
import TaskAssignment from "../src/modules/tasks/models/TaskAssignment.js";
import Employee from "../src/modules/employees/models/Employee.js";
import Notification from "../src/modules/notifications/models/Notification.js";

// Notifications go nowhere in these tests; sent ones are kept here.
const sent = [];
beforeEach(() => {
  sent.length = 0;
  mock.method(Notification, "insertMany", async (docs) => sent.push(...docs));
  mock.method(Employee, "find", () => chainOf([]));
});

import { DEFAULT_ROLE_PERMISSIONS } from "../src/modules/users/permissionDefaults.js";

const id = () => new mongoose.Types.ObjectId();

const chainOf = (value) => chain(value);

const chain = (value) => {
  const q = {
    populate: () => q,
    select: () => q,
    sort: () => q,
    skip: () => q,
    limit: () => q,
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
    mock.method(Employee, "find", (filter) => chain((filter.manager?.$in || []).some((m) => String(m) === String(me._id)) ? reports : []));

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
    mock.method(TaskAssignment, "countDocuments", async () => 0);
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

describe("task status, edit and reopen", () => {
  afterEach(() => mock.restoreAll());

  test("allowed status changes; a completed task is locked", () => {
    assert.equal(checkStatusChange("Pending", "In Progress"), true);
    assert.equal(checkStatusChange("In Progress", "In Progress"), false);
    assert.equal(checkStatusChange("On Hold", "Completed"), true);
    assert.throws(() => checkStatusChange("In Progress", "Pending"), /can't go from In Progress to Pending/);
    assert.throws(() => checkStatusChange("Completed", "In Progress"), /can reopen it/);
  });

  test("progress update keeps status and progress consistent", () => {
    assert.deepEqual(
      { ...planProgressUpdate({ status: "Pending", progress: 0 }, { status: "In Progress", progress: 40 }), completedAt: null },
      { status: "In Progress", progress: 40, statusChanged: true, completedAt: null }
    );
    const done = planProgressUpdate({ status: "In Progress", progress: 40 }, { status: "Completed" });
    assert.equal(done.progress, 100);
    assert.ok(done.completedAt instanceof Date);
    assert.throws(() => planProgressUpdate({ status: "In Progress", progress: 40 }, { progress: 100 }), /Completed when progress reaches 100/);
    assert.throws(() => planProgressUpdate({ status: "Completed", progress: 100 }, { progress: 50 }), /can reopen it/);
  });

  test("assigned by: self, manager (team scope) or HR (organisation scope)", () => {
    assert.equal(assignedByKindFor({ isSelfAssigned: true, level: "org" }), "self");
    assert.equal(assignedByKindFor({ isSelfAssigned: false, level: "team" }), "manager");
    assert.equal(assignedByKindFor({ isSelfAssigned: false, level: "org" }), "hr");
  });

  test("dates: the start can't be after the due date", () => {
    assert.doesNotThrow(() => checkTaskDates({ startDate: "2026-12-01", due: "2026-12-01" }));
    assert.throws(() => checkTaskDates({ startDate: "2026-12-02", due: "2026-12-01" }), /Start date/);
  });

  test("only the assigner edits (not once completed) and reopens", () => {
    const assigner = { _id: id() };
    const other = { _id: id() };
    assert.doesNotThrow(() => assertCanEdit({ status: "In Progress", assignedBy: assigner._id }, assigner));
    assert.throws(() => assertCanEdit({ status: "In Progress", assignedBy: assigner._id }, other), (e) => e.status === 403);
    assert.throws(() => assertCanEdit({ status: "Completed", assignedBy: assigner._id }, assigner), /Reopen it first/);
    assert.doesNotThrow(() => assertCanReopen({ status: "Completed", assignedBy: assigner._id }, assigner));
    assert.throws(() => assertCanReopen({ status: "Completed", assignedBy: assigner._id }, other), /Only the person who assigned/);
    assert.throws(() => assertCanReopen({ status: "On Hold", assignedBy: assigner._id }, assigner), /Only a completed task/);
  });

  // A stored task with save() and a history list.
  const storedTask = (fields) => {
    const doc = { _id: id(), activityHistory: [], saved: 0, ...fields };
    doc.save = async () => {
      doc.saved += 1;
      return doc;
    };
    return doc;
  };

  test("a status change is recorded with from and to", async () => {
    const me = { _id: id() };
    const doc = storedTask({ status: "Pending", progress: 0, assignedTo: me._id });
    mock.method(TaskAssignment, "findOne", async () => doc);
    mock.method(TaskAssignment, "findById", () => chain(doc));
    const out = await run(updateProgress, { params: { id: String(doc._id) }, body: { status: "In Progress", progress: 30 }, user: { _id: id() }, employee: me });
    assert.equal(out.status, 200);
    const change = doc.activityHistory.find((h) => h.action === "status_changed");
    assert.deepEqual([change.fromStatus, change.toStatus], ["Pending", "In Progress"]);
    assert.ok(doc.activityHistory.some((h) => h.action === "progress_updated"));
  });

  test("editing a completed task is refused; the assigner reopens it with a reason", async () => {
    const assigner = { _id: id() };
    const doc = storedTask({ status: "Completed", progress: 100, assignedBy: assigner._id, dueDate: new Date("2026-12-31"), completedAt: new Date() });
    mock.method(TaskAssignment, "findOne", async () => doc);
    mock.method(TaskAssignment, "findById", () => chain(doc));
    const params = { id: String(doc._id) };

    const edit = await run(editAssignment, { params, body: { title: "New" }, user: assigner, employee: null });
    assert.equal(edit.status, 400);
    assert.match(edit.body.message, /Reopen it first/);

    const notAssigner = await run(reopenAssignment, { params, body: { reason: "Missed a part" }, user: { _id: id() }, employee: null });
    assert.equal(notAssigner.status, 403);

    const noReason = await run(reopenAssignment, { params, body: {}, user: assigner, employee: null });
    assert.equal(noReason.status, 400);

    const reopened = await run(reopenAssignment, { params, body: { reason: "Missed a part" }, user: assigner, employee: null });
    assert.equal(reopened.status, 200);
    assert.equal(doc.status, "In Progress");
    assert.equal(doc.progress, 99);
    assert.equal(doc.completedAt, null);
    const entry = doc.activityHistory.at(-1);
    assert.deepEqual([entry.action, entry.fromStatus, entry.toStatus, entry.details], ["reopened", "Completed", "In Progress", "Missed a part"]);
  });

  test("editing an older task without a start date needs one", async () => {
    const assigner = { _id: id() };
    const doc = storedTask({ status: "Pending", progress: 0, assignedBy: assigner._id, startDate: null, dueDate: new Date("2026-12-31"), title: "Old" });
    mock.method(TaskAssignment, "findOne", async () => doc);
    mock.method(TaskAssignment, "findById", () => chain(doc));
    const params = { id: String(doc._id) };

    const missing = await run(editAssignment, { params, body: { title: "Renamed" }, user: assigner, employee: null });
    assert.equal(missing.status, 400);
    assert.match(missing.body.message, /Start date is required/);

    const ok = await run(editAssignment, { params, body: { title: "Renamed", startDate: "2026-12-01", priority: "Urgent" }, user: assigner, employee: null });
    assert.equal(ok.status, 200);
    assert.equal(doc.title, "Renamed");
    assert.equal(doc.priority, "Urgent");
    assert.equal(doc.startDate, "2026-12-01");
    assert.match(doc.activityHistory.at(-1).details, /title/);
  });

  test("a new task records who created it and its start date", async () => {
    const me = { _id: id(), employmentStatus: "active" };
    const created = [];
    mock.method(TaskAssignment, "create", async (doc) => {
      created.push(doc);
      return { _id: id(), ...doc };
    });
    mock.method(TaskAssignment, "findById", () => chain({}));
    const out = await run(createAssignment, {
      body: { title: "Plan", dueDate: "2026-12-31", startDate: "2026-12-10" },
      user: { _id: id() },
      employee: me,
      permissions: DEFAULT_ROLE_PERMISSIONS.employee,
    });
    assert.equal(out.status, 201);
    assert.equal(created[0].assignedByKind, "self");
    assert.equal(created[0].startDate, "2026-12-10");
    assert.equal(created[0].activityHistory[0].action, "created");

    const bad = await run(createAssignment, {
      body: { title: "Plan", dueDate: "2026-12-01", startDate: "2026-12-10" },
      user: { _id: id() },
      employee: me,
      permissions: DEFAULT_ROLE_PERMISSIONS.employee,
    });
    assert.equal(bad.status, 400);
  });
});
describe("helpers, filters and overdue", () => {
  afterEach(() => mock.restoreAll());

  const assigner = { _id: id() };
  const assignee = id();
  const task = { status: "In Progress", assignedBy: assigner._id, assignedTo: assignee, helpers: [] };
  const person = (_id = id()) => ({ _id, employmentStatus: "active" });

  test("the assigner adds a helper from their own scope", () => {
    const report = person();
    assert.doesNotThrow(() => assertCanAddHelper({ assignment: task, user: assigner, level: "team", reportIds: [report._id], helper: report }));
    assert.doesNotThrow(() => assertCanAddHelper({ assignment: task, user: assigner, level: "org", helper: person() }));
    assert.throws(() => assertCanAddHelper({ assignment: task, user: assigner, level: "team", reportIds: [], helper: person() }), /help request/);
    assert.throws(() => assertCanAddHelper({ assignment: task, user: { _id: id() }, level: "org", helper: report }), /Only the person who assigned/);
    assert.throws(() => assertCanAddHelper({ assignment: task, user: assigner, level: "org", helper: person(assignee) }), /assignee can't also be a helper/);
    assert.throws(
      () => assertCanAddHelper({ assignment: { ...task, helpers: [{ employee: report._id }] }, user: assigner, level: "org", helper: report }),
      (e) => e.status === 409
    );
    assert.throws(() => assertCanAddHelper({ assignment: { ...task, status: "Completed" }, user: assigner, level: "org", helper: report }), /completed task/);
  });

  test("the assigner removes a helper", () => {
    const h = id();
    assert.doesNotThrow(() => assertCanRemoveHelper({ assignment: { ...task, helpers: [{ employee: h }] }, user: assigner, helperId: String(h) }));
    assert.throws(() => assertCanRemoveHelper({ assignment: task, user: assigner, helperId: String(h) }), (e) => e.status === 404);
  });

  test("overdue: due before today in IST and not completed", () => {
    const today = "2026-12-07";
    assert.equal(isOverdue({ status: "Pending", dueDate: new Date("2026-12-06") }, today), true);
    assert.equal(isOverdue({ status: "Pending", dueDate: new Date("2026-12-07") }, today), false);
    // An older task due late on the 6th UTC is the 7th in IST.
    assert.equal(isOverdue({ status: "Pending", dueDate: new Date("2026-12-06T20:00:00Z") }, today), false);
    assert.equal(isOverdue({ status: "Completed", dueDate: new Date("2026-12-01") }, today), false);
  });

  test("list filters", () => {
    const me = { _id: id() };
    const user = { _id: id() };
    const today = "2026-12-07";
    assert.deepEqual(taskListFilter({ query: { priority: "High", status: "On Hold" }, today }), { priority: "High", status: "On Hold" });
    const overdue = taskListFilter({ query: { overdue: "true" }, today });
    assert.deepEqual(overdue.status, { $ne: "Completed" });
    assert.equal(overdue.dueDate.$lt.toISOString(), "2026-12-06T18:30:00.000Z");
    assert.throws(() => taskListFilter({ query: { overdue: "true", status: "Completed" }, today }), /never overdue/);
    const team = [id(), id()];
    assert.deepEqual(taskListFilter({ query: { employee: "e1" }, today, teamIds: team }).$and, [{ assignedTo: "e1" }, { assignedTo: { $in: team } }]);
    assert.deepEqual(taskListFilter({ query: { view: "helping" }, today, employee: me }).$and, [{ "helpers.employee": me._id }]);
    assert.deepEqual(taskListFilter({ query: { view: "assigned" }, today, user }).$and, [{ assignedBy: user._id }]);
    assert.throws(() => taskListFilter({ query: { priority: "Critical" }, today }), /priority/);
    assert.throws(() => taskListFilter({ query: { view: "all" }, today }), /View must be/);
  });

  test("paging", () => {
    assert.deepEqual(pageOf({}), { page: 1, limit: 500, skip: 0 });
    assert.deepEqual(pageOf({ page: "3", limit: "20" }), { page: 3, limit: 20, skip: 40 });
    assert.throws(() => pageOf({ page: "0" }), /Page/);
    assert.throws(() => pageOf({ limit: "501" }), /Limit/);
  });

  test("the list combines scope and filters", async () => {
    const me = { _id: id() };
    const seen = [];
    mock.method(TaskAssignment, "find", (filter) => {
      seen.push(filter);
      return chain([]);
    });
    mock.method(TaskAssignment, "countDocuments", async () => 7);
    const out = await run(listAssignments, {
      query: { priority: "Urgent", overdue: "true", limit: "10" },
      user: { _id: id() },
      employee: me,
      permissions: DEFAULT_ROLE_PERMISSIONS.employee,
    });
    assert.equal(out.status, 200);
    assert.equal(out.body.total, 7);
    assert.equal(out.body.limit, 10);
    assert.equal(seen[0].priority, "Urgent");
    assert.ok(seen[0].$or, "scope kept");
    assert.ok(seen[0].dueDate.$lt instanceof Date);
  });

  test("adding a helper is recorded in the history", async () => {
    const helper = person();
    const doc = { _id: id(), ...task, helpers: [], activityHistory: [], save: async () => doc };
    mock.method(TaskAssignment, "findOne", async () => doc);
    mock.method(TaskAssignment, "findById", () => chain(doc));
    mock.method(Employee, "findById", async () => helper);
    const out = await run(addHelper, {
      params: { id: String(doc._id) },
      body: { employeeId: String(helper._id) },
      user: assigner,
      employee: null,
      permissions: DEFAULT_ROLE_PERMISSIONS.hr,
    });
    assert.equal(out.status, 201);
    assert.equal(String(doc.helpers[0].employee), String(helper._id));
    assert.equal(doc.activityHistory.at(-1).action, "helper_added");
  });
});