// Task breakdown steps: who may plan them (the assignee or a helper, their
// manager, HR), who added and last changed each step, links to the task's
// help requests, and that a save really stores the steps (it didn't from
// 4 Dec 2026, commit 5f269b2). Models are stubbed.
import { afterEach, describe, mock, test } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import {
  breakdownEditorRole,
  firstForeignHelpLink,
  stampStep,
  stepChanged,
} from "../src/modules/tasks/services/taskAssignmentRules.js";
import { saveBreakdown } from "../src/modules/tasks/controllers/taskAssignment.js";
import TaskAssignment from "../src/modules/tasks/models/TaskAssignment.js";
import TeamHelpRequest from "../src/modules/tasks/models/TeamHelpRequest.js";
import Employee from "../src/modules/employees/models/Employee.js";

const id = () => new mongoose.Types.ObjectId();

const chain = (value) => {
  const q = {
    populate: () => q,
    select: () => q,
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
    handler(req, res, (error) => resolve({ status: error.status || 500, body: { message: error.message }, error }));
  });

const WORKER = ["task_assignment.read", "task_assignment.progress"];
const MANAGER = ["task_assignment.read", "task_assignment.team.read", "task_assignment.progress", "task_assignment.review"];
const HR = ["task_assignment.org.read", "task_assignment.review"];

describe("breakdown rules", () => {
  const me = id();
  const report = id();
  const stranger = id();
  const task = (assignedTo, helpers = []) => ({ assignedTo, helpers: helpers.map((employee) => ({ employee })) });

  test("the assignee and a helper plan their own task", () => {
    assert.equal(breakdownEditorRole({ permissions: WORKER, employeeIds: [me], employee: { _id: me }, assignment: task(me) }), "worker");
    assert.equal(breakdownEditorRole({ permissions: WORKER, employeeIds: [me], employee: { _id: me }, assignment: task(stranger, [me]) }), "worker");
  });

  test("a manager plans tasks of their reporting tree, not others'", () => {
    const manager = { _id: me };
    assert.equal(breakdownEditorRole({ permissions: MANAGER, employeeIds: [me, report], employee: manager, assignment: task(report) }), "reviewer");
    assert.throws(
      () => breakdownEditorRole({ permissions: MANAGER, employeeIds: [me, report], employee: manager, assignment: task(stranger) }),
      (e) => e.status === 404
    );
  });

  test("HR plans any task, with or without an employee profile", () => {
    assert.equal(breakdownEditorRole({ permissions: HR, employeeIds: null, employee: null, assignment: task(stranger) }), "reviewer");
    assert.equal(breakdownEditorRole({ permissions: HR, employeeIds: null, employee: { _id: me }, assignment: task(report) }), "reviewer");
  });

  test("seeing a task without the review permission is not enough", () => {
    assert.throws(
      () => breakdownEditorRole({ permissions: ["task_assignment.org.read"], employeeIds: null, employee: { _id: me }, assignment: task(report) }),
      (e) => e.status === 403
    );
    assert.throws(
      () => breakdownEditorRole({ permissions: WORKER, employeeIds: [me], employee: { _id: me }, assignment: task(report) }),
      (e) => e.status === 404
    );
  });

  const base = {
    title: "Draft",
    description: "",
    date: "2026-12-10",
    startTime: "10:00",
    endTime: "11:00",
    status: "Incomplete",
    employeeRemark: "",
    blocker: { hasBlocker: false, description: "", resolutionPlan: "", status: "Open", resolutionNote: "" },
    helpRequest: null,
  };

  test("a step changes when any planned field, the blocker or the help link changes", () => {
    assert.equal(stepChanged(base, { ...base }), false);
    assert.equal(stepChanged(base, { ...base, endTime: "12:00" }), true);
    assert.equal(stepChanged(base, { ...base, employeeRemark: "done" }), true);
    assert.equal(stepChanged(base, { ...base, blocker: { ...base.blocker, hasBlocker: true } }), true);
    assert.equal(stepChanged(base, { ...base, helpRequest: String(id()) }), true);
    const link = id();
    assert.equal(stepChanged({ ...base, helpRequest: link }, { ...base, helpRequest: String(link) }), false);
  });

  test("a new step is added by the user; an existing one keeps its author", () => {
    const now = new Date("2026-12-10T05:00:00Z");
    const earlier = new Date("2026-12-09T05:00:00Z");
    const author = id();
    const editor = id();

    const added = stampStep({ step: base, existing: null, userId: editor, now });
    assert.deepEqual([added.createdBy, added.createdAt, added.updatedBy, added.updatedAt], [editor, now, editor, now]);

    const existing = { ...base, createdBy: author, createdAt: earlier, updatedBy: author, updatedAt: earlier };
    const same = stampStep({ step: { ...base }, existing, userId: editor, now });
    assert.deepEqual([same.createdBy, same.updatedBy, same.updatedAt], [author, author, earlier]);

    const changed = stampStep({ step: { ...base, title: "Final" }, existing, userId: editor, now });
    assert.deepEqual([changed.createdBy, changed.createdAt, changed.updatedBy, changed.updatedAt], [author, earlier, editor, now]);

    const old = stampStep({ step: { ...base, title: "Final" }, existing: { ...base }, userId: editor, now });
    assert.equal(old.createdBy, null, "steps saved before authorship was recorded stay unattributed");
  });

  test("help links: only this task's requests", () => {
    const mine = id();
    const other = id();
    assert.equal(firstForeignHelpLink([null, String(mine)], [mine]), 0);
    assert.equal(firstForeignHelpLink([String(mine), null, String(other)], [mine]), 3);
  });
});

describe("saving a breakdown", () => {
  afterEach(() => mock.restoreAll());

  const assignee = { _id: id() };
  const managerEmployee = { _id: id() };
  const userOf = () => ({ _id: id() });

  const step = (overrides = {}) => ({
    title: "Write the report",
    description: "",
    date: "2026-12-10",
    startTime: "10:00",
    endTime: "11:30",
    status: "In Progress",
    employeeRemark: "",
    ...overrides,
  });

  const stubTask = (fields = {}) => {
    const doc = {
      _id: id(),
      assignedTo: assignee._id,
      helpers: [],
      status: "In Progress",
      breakdown: [],
      activityHistory: [],
      saved: 0,
      async save() {
        this.saved += 1;
      },
      ...fields,
    };
    mock.method(TaskAssignment, "findOne", async () => doc);
    mock.method(TaskAssignment, "populate", async (value) => value);
    return doc;
  };

  test("the assignee's steps are stored, each recording who added it", async () => {
    const task = stubTask();
    const user = userOf();
    const result = await run(saveBreakdown, {
      params: { id: String(task._id) },
      body: { steps: [step(), step({ title: "Send it", startTime: "12:00", endTime: "12:30" })] },
      user,
      employee: assignee,
      permissions: WORKER,
    });

    assert.equal(result.status, 200, result.body.message);
    assert.equal(task.saved, 1);
    assert.equal(task.breakdown.length, 2, "the steps are stored (regression: they were dropped)");
    assert.deepEqual(task.breakdown.map((s) => s.title), ["Write the report", "Send it"]);
    assert.ok(task.breakdown.every((s) => String(s.createdBy) === String(user._id) && s.createdAt instanceof Date));
    assert.equal(task.activityHistory.at(-1).action, "breakdown_updated");
    assert.equal(String(task.activityHistory.at(-1).actorUser), String(user._id));
  });

  test("HR without an employee profile can add steps", async () => {
    const task = stubTask();
    const hrUser = userOf();
    const result = await run(saveBreakdown, {
      params: { id: String(task._id) },
      body: { steps: [step()] },
      user: hrUser,
      employee: null,
      permissions: HR,
    });

    assert.equal(result.status, 200, result.body.message);
    assert.equal(String(task.breakdown[0].createdBy), String(hrUser._id));
    assert.equal(task.activityHistory.at(-1).actor, null);
  });

  test("a manager adds a step to a report's task; the assignee's step keeps its author", async () => {
    const author = id();
    const earlier = new Date("2026-12-09T05:00:00Z");
    const existing = {
      ...step(),
      _id: id(),
      blocker: { hasBlocker: false, description: "", resolutionPlan: "", status: "Open", resolutionNote: "" },
      managerRemark: "",
      helpRequest: null,
      createdBy: author,
      createdAt: earlier,
      updatedBy: author,
      updatedAt: earlier,
    };
    const task = stubTask({ breakdown: [existing] });
    mock.method(Employee, "find", () => chain([{ _id: assignee._id }]));
    const managerUser = userOf();

    const result = await run(saveBreakdown, {
      params: { id: String(task._id) },
      body: { steps: [{ ...step(), _id: String(existing._id) }, step({ title: "Review", startTime: "14:00", endTime: "15:00" })] },
      user: managerUser,
      employee: managerEmployee,
      permissions: MANAGER,
    });

    assert.equal(result.status, 200, result.body.message);
    const [kept, added] = task.breakdown;
    assert.equal(String(kept.createdBy), String(author));
    assert.equal(String(kept.updatedBy), String(author), "unchanged step: last editor unchanged");
    assert.equal(String(added.createdBy), String(managerUser._id));
  });

  test("a step may link one of this task's help requests, not another task's", async () => {
    const own = id();
    const foreign = id();
    mock.method(TeamHelpRequest, "find", (filter) =>
      chain(filter._id.$in.filter((value) => String(value) === String(own)).map((value) => ({ _id: value })))
    );

    let task = stubTask();
    let result = await run(saveBreakdown, {
      params: { id: String(task._id) },
      body: { steps: [step({ helpRequest: String(own) })] },
      user: userOf(),
      employee: assignee,
      permissions: WORKER,
    });
    assert.equal(result.status, 200, result.body.message);
    assert.equal(String(task.breakdown[0].helpRequest), String(own));

    mock.method(TaskAssignment, "findOne", async () => (task = stubTask()));
    result = await run(saveBreakdown, {
      params: { id: String(task._id) },
      body: { steps: [step(), step({ helpRequest: { _id: String(foreign) } })] },
      user: userOf(),
      employee: assignee,
      permissions: WORKER,
    });
    assert.equal(result.status, 400);
    assert.match(result.body.message, /Step 2: That help request isn't one of this task's/);
    assert.equal(task.saved, 0);
  });

  test("someone who can't see the task gets 404 and nothing is saved", async () => {
    const task = stubTask();
    const outsider = { _id: id() };
    const result = await run(saveBreakdown, {
      params: { id: String(task._id) },
      body: { steps: [step()] },
      user: userOf(),
      employee: outsider,
      permissions: WORKER,
    });
    assert.equal(result.status, 404);
    assert.equal(task.saved, 0);
    assert.equal(task.breakdown.length, 0);
  });
});
