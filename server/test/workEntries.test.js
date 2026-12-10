// Work breakdown API (work-breakdown/controllers/workEntries.js) with
// stubbed models and the default role permissions: who may read, add,
// change, delete and remark; locks; a DAR line's fixed date and the
// task's entries under it; deleting a branch. No database.
import { afterEach, beforeEach, describe, mock, test } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import {
  createEntry,
  deleteEntry,
  listEntries,
  saveManagerRemark,
  summary,
  updateEntry,
} from "../src/modules/work-breakdown/controllers/workEntries.js";
import WorkEntry from "../src/modules/work-breakdown/models/WorkEntry.js";
import TaskAssignment from "../src/modules/tasks/models/TaskAssignment.js";
import TeamHelpRequest from "../src/modules/tasks/models/TeamHelpRequest.js";
import DailyReport from "../src/modules/daily-reports/models/DailyReport.js";
import Employee from "../src/modules/employees/models/Employee.js";
import { DEFAULT_ROLE_PERMISSIONS } from "../src/modules/users/permissionDefaults.js";
import { todayStr } from "../src/shared/utils/time.js";
import { addDays } from "../src/shared/utils/rules.js";

const id = () => new mongoose.Types.ObjectId();

const chain = (value) => {
  const q = {
    populate: () => q,
    select: () => q,
    sort: () => q,
    lean: () => q,
    then: (res, rej) => Promise.resolve(typeof value === "function" ? value() : value).then(res, rej),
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

// People: the owner, their manager, a helper on the task, a colleague
// outside the team, and HR without an employee profile.
const person = (role, withEmployee = true) => ({
  user: { _id: id() },
  employee: withEmployee ? { _id: id() } : null,
  permissions: [...DEFAULT_ROLE_PERMISSIONS[role]],
});
let owner, manager, helper, colleague, hr;
let task, report, entries, created, updated, softDeleted;

const YESTERDAY = addDays(todayStr(), -1);
const body = (extra = {}) => ({ text: "Called the client", date: YESTERDAY, startTime: "10:00", endTime: "11:00", ...extra });

const req = (who, extra = {}) => ({ user: who.user, employee: who.employee, permissions: who.permissions, query: {}, params: {}, body: {}, ...extra });

const entryDoc = (fields) => {
  const doc = {
    _id: id(),
    parentType: "task",
    task: task._id,
    owner: owner.employee._id,
    parentEntry: null,
    depth: 1,
    ancestors: [],
    date: YESTERDAY,
    startTime: "09:00",
    endTime: "12:00",
    minutes: 180,
    text: "Work",
    helpers: [],
    createdBy: owner.user._id,
    createdByEmployee: owner.employee._id,
    deletedAt: null,
    ...fields,
  };
  doc.save = async () => {
    updated = doc;
    return doc;
  };
  return doc;
};

const matches = (entry, filter) =>
  Object.entries(filter).every(([key, value]) => {
    if (key === "deletedAt") return entry.deletedAt == null;
    if (key === "ancestors") return (entry.ancestors || []).some((a) => String(a) === String(value));
    if (key === "_id" && value?.$in) return value.$in.some((v) => String(v) === String(entry._id));
    if (value === null) return entry[key] == null;
    if (value?.$nin) return !value.$nin.some((v) => String(v) === String(entry[key]));
    if (value?.$in) return value.$in.some((v) => String(v) === String(entry[key]));
    return String(entry[key]) === String(value);
  });

beforeEach(() => {
  owner = person("employee");
  manager = person("manager");
  helper = person("employee");
  colleague = person("employee");
  hr = person("hr", false);
  task = { _id: id(), assignedTo: owner.employee._id, helpers: [{ employee: helper.employee._id }], status: "In Progress", title: "Client follow-up" };
  report = {
    _id: id(),
    employee: owner.employee._id,
    reportDate: YESTERDAY,
    overallStatus: "Draft",
    tasks: [{ _id: id(), taskAssignment: task._id }],
  };
  entries = [];
  created = null;
  updated = null;
  softDeleted = null;

  mock.method(TaskAssignment, "findOne", (filter) => chain(String(filter._id) === String(task._id) ? task : null));
  mock.method(TaskAssignment, "find", () => chain([task]));
  mock.method(DailyReport, "findById", (value) => chain(String(value) === String(report._id) ? report : null));
  // The manager's only report is the owner.
  mock.method(Employee, "find", (filter) =>
    chain((filter.manager?.$in || []).some((m) => String(m) === String(manager.employee._id)) ? [{ _id: owner.employee._id }] : [])
  );
  mock.method(Employee, "countDocuments", async (filter) => filter._id.$in.length);
  mock.method(TeamHelpRequest, "exists", async () => null);
  mock.method(WorkEntry, "find", (filter) => chain(() => entries.filter((entry) => matches(entry, filter))));
  mock.method(WorkEntry, "findOne", (filter) => chain(() => entries.find((entry) => matches(entry, filter)) || null));
  mock.method(WorkEntry, "findById", (value) => chain(() => entries.find((entry) => String(entry._id) === String(value)) || created));
  mock.method(WorkEntry, "countDocuments", async (filter) => entries.filter((entry) => matches(entry, filter)).length);
  mock.method(WorkEntry, "create", async (doc) => {
    created = { _id: id(), ...doc };
    return created;
  });
  mock.method(WorkEntry, "updateMany", async (filter, update) => {
    softDeleted = { ids: filter._id.$in.map(String), update };
  });
});

afterEach(() => mock.restoreAll());

const onTask = { query: () => ({ task: String(task._id) }), body: (extra) => ({ task: String(task._id), ...body(extra) }) };

describe("reading a task's breakdown", () => {
  test("the owner reads it and may add", async () => {
    entries.push(entryDoc({}));
    const { status, body: out } = await run(listEntries, req(owner, { query: onTask.query() }));
    assert.equal(status, 200);
    assert.equal(out.entries.length, 1);
    assert.equal(out.entries[0].mine, true);
    assert.deepEqual(out.access, { canAdd: true, canRemark: false, locked: false });
    assert.deepEqual(out.summary.root, { count: 1, allCount: 1, minutes: 180 });
  });

  test("another employee gets 404 on reading, adding, changing and deleting", async () => {
    const entry = entryDoc({});
    entries.push(entry);
    assert.equal((await run(listEntries, req(colleague, { query: onTask.query() }))).status, 404);
    assert.equal((await run(createEntry, req(colleague, { body: onTask.body() }))).status, 404);
    assert.equal((await run(updateEntry, req(colleague, { params: { id: String(entry._id) }, body: { text: "Mine now" } }))).status, 404);
    assert.equal((await run(deleteEntry, req(colleague, { params: { id: String(entry._id) } }))).status, 404);
    assert.equal((await run(saveManagerRemark, req(colleague, { params: { id: String(entry._id) }, body: { managerRemark: "x" } }))).status, 404);
    assert.equal(created, null);
    assert.equal(updated, null);
    assert.equal(softDeleted, null);
  });

  test("the summary leaves out tasks the user can't see", async () => {
    const mine = await run(summary, req(owner, { query: { tasks: String(task._id) } }));
    assert.deepEqual(Object.keys(mine.body.tasks), [String(task._id)]);
    const theirs = await run(summary, req(colleague, { query: { tasks: String(task._id) } }));
    assert.deepEqual(theirs.body.tasks, {});
  });

  test("the manager reads and remarks but doesn't add; HR the same without an employee profile", async () => {
    for (const who of [manager, hr]) {
      const { status, body: out } = await run(listEntries, req(who, { query: onTask.query() }));
      assert.equal(status, 200);
      assert.deepEqual(out.access, { canAdd: false, canRemark: true, locked: false });
      assert.equal((await run(createEntry, req(who, { body: onTask.body() }))).status, 403);
    }
  });

  test("a manager outside the owner's chain gets 404", async () => {
    const other = person("manager");
    assert.equal((await run(listEntries, req(other, { query: onTask.query() }))).status, 404);
  });
});

describe("adding and changing", () => {
  test("the owner adds an entry, stamped with who and when", async () => {
    const { status, body: out } = await run(createEntry, req(owner, { body: onTask.body({ employeeRemark: "Went well" }) }));
    assert.equal(status, 201);
    assert.equal(created.owner, owner.employee._id);
    assert.equal(created.createdBy, owner.user._id);
    assert.equal(created.createdByEmployee, owner.employee._id);
    assert.equal(created.minutes, 60);
    assert.equal(created.depth, 1);
    assert.equal(created.employeeRemark, "Went well");
    assert.deepEqual(out.warnings, []);
  });

  test("a sub-entry goes one level down and must fit its parent's time; overlaps only warn", async () => {
    const top = entryDoc({});
    const sibling = entryDoc({ parentEntry: top._id, depth: 2, ancestors: [top._id], startTime: "10:00", endTime: "10:30", minutes: 30 });
    entries.push(top, sibling);
    const ok = await run(createEntry, req(owner, { body: onTask.body({ parentEntry: String(top._id), startTime: "10:15", endTime: "10:45" }) }));
    assert.equal(ok.status, 201);
    assert.equal(created.depth, 2);
    assert.deepEqual(created.ancestors.map(String), [String(top._id)]);
    assert.equal(ok.body.warnings.length, 1);
    const outside = await run(createEntry, req(owner, { body: onTask.body({ parentEntry: String(top._id), startTime: "08:00", endTime: "09:30" }) }));
    assert.equal(outside.status, 400);
  });

  test("a helper on the task adds entries but can't change the owner's", async () => {
    const ownerEntry = entryDoc({});
    entries.push(ownerEntry);
    assert.equal((await run(createEntry, req(helper, { body: onTask.body() }))).status, 201);
    assert.equal(created.createdByEmployee, helper.employee._id);
    assert.equal(created.owner, owner.employee._id);
    const change = await run(updateEntry, req(helper, { params: { id: String(ownerEntry._id) }, body: { text: "Changed" } }));
    assert.equal(change.status, 403);
  });

  test("the owner edits their own entry; a new time must still hold its sub-entries", async () => {
    const top = entryDoc({});
    entries.push(top, entryDoc({ parentEntry: top._id, depth: 2, ancestors: [top._id], startTime: "11:00", endTime: "11:30", minutes: 30 }));
    const ok = await run(updateEntry, req(owner, { params: { id: String(top._id) }, body: { text: "Client calls" } }));
    assert.equal(ok.status, 200);
    assert.equal(updated.text, "Client calls");
    assert.equal(updated.updatedBy, owner.user._id);
    const tooShort = await run(updateEntry, req(owner, { params: { id: String(top._id) }, body: { endTime: "10:00" } }));
    assert.equal(tooShort.status, 400);
    assert.match(tooShort.body.message, /outside the new time/);
  });

  test("a help request must be one of the task's", async () => {
    const out = await run(createEntry, req(owner, { body: onTask.body({ helped: true, helpers: [String(helper.employee._id)], helpRequest: String(id()) }) }));
    assert.equal(out.status, 400);
    assert.match(out.body.message, /help request/);
  });

  test("a completed task is read-only; the manager remark still works", async () => {
    task.status = "Completed";
    const entry = entryDoc({});
    entries.push(entry);
    assert.equal((await run(createEntry, req(owner, { body: onTask.body() }))).status, 400);
    assert.equal((await run(updateEntry, req(owner, { params: { id: String(entry._id) }, body: { text: "x" } }))).status, 400);
    const remark = await run(saveManagerRemark, req(manager, { params: { id: String(entry._id) }, body: { managerRemark: "  Good  " } }));
    assert.equal(remark.status, 200);
    assert.equal(updated.managerRemark, "Good");
    assert.equal(updated.managerRemarkBy, manager.user._id);
    assert.ok(updated.managerRemarkAt instanceof Date);
  });

  test("nobody writes a manager remark on their own entry", async () => {
    const own = entryDoc({ createdBy: manager.user._id, createdByEmployee: manager.employee._id });
    entries.push(own);
    task.assignedTo = manager.employee._id;
    const out = await run(saveManagerRemark, req(manager, { params: { id: String(own._id) }, body: { managerRemark: "Great job, me" } }));
    assert.equal(out.status, 403);
  });
});

describe("deleting", () => {
  test("an entry with sub-entries goes only with them, and only if they're all one's own", async () => {
    const top = entryDoc({});
    const child = entryDoc({ parentEntry: top._id, depth: 2, ancestors: [top._id] });
    const grandchild = entryDoc({ parentEntry: child._id, depth: 3, ancestors: [top._id, child._id] });
    entries.push(top, child, grandchild);
    const blocked = await run(deleteEntry, req(owner, { params: { id: String(top._id) } }));
    assert.equal(blocked.status, 409);
    assert.match(blocked.body.message, /2 breakdowns under it/);
    const ok = await run(deleteEntry, req(owner, { params: { id: String(top._id) }, query: { withChildren: "1" } }));
    assert.equal(ok.status, 200);
    assert.deepEqual(softDeleted.ids, [top, child, grandchild].map((e) => String(e._id)));
    assert.equal(softDeleted.update.$set.deletedBy, owner.user._id);
  });

  test("a branch holding a helper's entry can't be deleted by the owner", async () => {
    const top = entryDoc({});
    entries.push(top, entryDoc({ parentEntry: top._id, depth: 2, ancestors: [top._id], createdBy: helper.user._id, createdByEmployee: helper.employee._id }));
    const out = await run(deleteEntry, req(owner, { params: { id: String(top._id) }, query: { withChildren: "1" } }));
    assert.equal(out.status, 403);
    assert.equal(softDeleted, null);
  });
});

describe("a daily report line", () => {
  const onLine = (extra) => ({ report: String(report._id), line: String(report.tasks[0]._id), ...body(extra) });

  test("entries are on the report's date; Draft adds, Submitted doesn't, Revision Required does again", async () => {
    const draft = await run(createEntry, req(owner, { body: onLine({ date: undefined }) }));
    assert.equal(draft.status, 201);
    assert.equal(created.date, report.reportDate);
    assert.equal(created.parentType, "dar_line");
    assert.equal((await run(createEntry, req(owner, { body: onLine({ date: addDays(YESTERDAY, -1) }) }))).status, 400);

    report.overallStatus = "Submitted";
    assert.equal((await run(createEntry, req(owner, { body: onLine() }))).status, 400);
    report.overallStatus = "Revision Required";
    assert.equal((await run(createEntry, req(owner, { body: onLine() }))).status, 201);
  });

  test("the linked task's entries on that date show read-only under the line", async () => {
    entries.push(entryDoc({ text: "Same day" }), entryDoc({ text: "Other day", date: addDays(YESTERDAY, -1) }));
    const { status, body: out } = await run(
      listEntries,
      req(owner, { query: { report: String(report._id), line: String(report.tasks[0]._id) } })
    );
    assert.equal(status, 200);
    assert.equal(out.fixedDate, YESTERDAY);
    assert.equal(out.entries.length, 0);
    assert.deepEqual(out.fromTask.entries.map((e) => e.text), ["Same day"]);
    assert.equal(out.fromTask.task.title, "Client follow-up");
  });

  test("entries of a line removed from the report are listed read-only; others get 404", async () => {
    const line = report.tasks[0]._id;
    const gone = id();
    entries.push(
      entryDoc({ parentType: "dar_line", task: null, report: report._id, line, text: "Current line" }),
      entryDoc({ parentType: "dar_line", task: null, report: report._id, line: gone, text: "Removed line" })
    );
    const { status, body: out } = await run(listEntries, req(manager, { query: { report: String(report._id), removed: "1" } }));
    assert.equal(status, 200);
    assert.deepEqual(out.entries.map((e) => e.text), ["Removed line"]);
    assert.deepEqual(out.access, { canAdd: false, canRemark: false, locked: true });
    assert.equal((await run(listEntries, req(colleague, { query: { report: String(report._id), removed: "1" } }))).status, 404);
  });

  test("another employee can't read a report line's entries", async () => {
    const out = await run(listEntries, req(colleague, { query: { report: String(report._id), line: String(report.tasks[0]._id) } }));
    assert.equal(out.status, 404);
  });
});
