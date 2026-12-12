// One task's detail, comments and files (tasks/controllers/taskDetail.js
// and the rules behind it). Models stubbed; no files touch the disk
// except a temporary one that the failure path must remove.
import { afterEach, beforeEach, describe, mock, test } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { setFileStoreForTests } from "../src/shared/storage/fileStore.js";
import { createMemoryFileStore } from "./helpers/memoryFileStore.js";

import {
  assertCanAttach,
  assertCanRemoveAttachment,
  canSeeTask,
  isParticipant,
  MAX_TASK_ATTACHMENTS,
} from "../src/modules/tasks/services/taskAssignmentRules.js";
import { addComment, getAssignment, removeAttachment, uploadAttachment } from "../src/modules/tasks/controllers/taskDetail.js";
import TaskAssignment from "../src/modules/tasks/models/TaskAssignment.js";
import Employee from "../src/modules/employees/models/Employee.js";
import Notification from "../src/modules/notifications/models/Notification.js";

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
  // lean() for the notification lookup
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
    handler(req, res, (error) => resolve({ status: error.statusCode || error.status || 500, body: { message: error.message } }));
  });

// A real subdocument array behaviour is not needed: a small stand-in.
const storedTask = (fields) => {
  const doc = { _id: id(), isActive: true, status: "In Progress", activityHistory: [], comments: [], attachments: [], helpers: [], ...fields };
  doc.attachments.id = (value) => doc.attachments.find((a) => String(a._id) === String(value)) || null;
  doc.save = async () => doc;
  return doc;
};

describe("task visibility and participants", () => {
  const assignee = { _id: id() };
  const helper = { _id: id() };
  const assigner = { _id: id() };
  const task = { assignedTo: assignee._id, assignedBy: assigner._id, helpers: [{ employee: helper._id }], attachments: [] };

  test("seen by those in scope and by helpers", () => {
    assert.equal(canSeeTask({ employeeIds: [assignee._id], employee: assignee, assignment: task }), true);
    assert.equal(canSeeTask({ employeeIds: [helper._id], employee: helper, assignment: task }), true);
    assert.equal(canSeeTask({ employeeIds: null, employee: null, assignment: task }), true);
    assert.equal(canSeeTask({ employeeIds: [id()], employee: { _id: id() }, assignment: task }), false);
  });

  test("participants: assignee, helpers and the assigner", () => {
    assert.ok(isParticipant({ assignment: task, user: { _id: id() }, employee: assignee }));
    assert.ok(isParticipant({ assignment: task, user: { _id: id() }, employee: helper }));
    assert.ok(isParticipant({ assignment: task, user: assigner, employee: null }));
    assert.ok(!isParticipant({ assignment: task, user: { _id: id() }, employee: { _id: id() } }));
  });

  test("files: participants add them while the task is open, up to the limit", () => {
    assert.doesNotThrow(() => assertCanAttach({ assignment: task, user: { _id: id() }, employee: assignee }));
    assert.throws(() => assertCanAttach({ assignment: { ...task, status: "Completed" }, user: assigner, employee: null }), /completed task/);
    assert.throws(() => assertCanAttach({ assignment: task, user: { _id: id() }, employee: { _id: id() } }), (e) => e.status === 403);
    const full = { ...task, attachments: Array.from({ length: MAX_TASK_ATTACHMENTS }, () => ({ removedAt: null })) };
    assert.throws(() => assertCanAttach({ assignment: full, user: assigner, employee: null }), /at most/);
    const withRemoved = { ...task, attachments: Array.from({ length: MAX_TASK_ATTACHMENTS }, () => ({ removedAt: new Date() })) };
    assert.doesNotThrow(() => assertCanAttach({ assignment: withRemoved, user: assigner, employee: null }));
  });

  test("only the uploader removes a file", () => {
    const uploader = { _id: id() };
    const attachment = { uploadedBy: uploader._id, removedAt: null };
    assert.doesNotThrow(() => assertCanRemoveAttachment({ assignment: task, attachment, user: uploader }));
    assert.throws(() => assertCanRemoveAttachment({ assignment: task, attachment, user: { _id: id() } }), (e) => e.status === 403);
    assert.throws(() => assertCanRemoveAttachment({ assignment: task, attachment: { ...attachment, removedAt: new Date() }, user: uploader }), (e) => e.status === 404);
  });
});

describe("task detail controller", () => {
  afterEach(() => mock.restoreAll());

  const me = { _id: id() };
  const user = { _id: id() };
  const employeePerms = DEFAULT_ROLE_PERMISSIONS.employee;

  test("a task outside the user's scope is not found", async () => {
    const doc = storedTask({ assignedTo: id() });
    mock.method(TaskAssignment, "findOne", () => chain(doc));
    const out = await run(getAssignment, { params: { id: String(doc._id) }, user, employee: me, permissions: employeePerms });
    assert.equal(out.status, 404);
  });

  test("detail hides removed files", async () => {
    const doc = storedTask({ assignedTo: me._id, attachments: [{ _id: id(), originalName: "a.pdf" }, { _id: id(), originalName: "b.pdf", removedAt: new Date() }] });
    mock.method(TaskAssignment, "findOne", () => chain(doc));
    const out = await run(getAssignment, { params: { id: String(doc._id) }, user, employee: me, permissions: employeePerms });
    assert.equal(out.status, 200);
    assert.deepEqual(out.body.assignment.attachments.map((a) => a.originalName), ["a.pdf"]);
  });

  test("a comment is added and recorded in the history", async () => {
    const doc = storedTask({ assignedTo: me._id });
    mock.method(TaskAssignment, "findOne", () => chain(doc));
    const empty = await run(addComment, { params: { id: String(doc._id) }, body: { text: "  " }, user, employee: me, permissions: employeePerms });
    assert.equal(empty.status, 400);
    const out = await run(addComment, { params: { id: String(doc._id) }, body: { text: "Started on the draft" }, user, employee: me, permissions: employeePerms });
    assert.equal(out.status, 201);
    assert.equal(doc.comments[0].text, "Started on the draft");
    assert.equal(doc.activityHistory.at(-1).action, "comment_added");
  });

  test("a manager comments on a report's task", async () => {
    const report = id();
    const doc = storedTask({ assignedTo: report });
    mock.method(TaskAssignment, "findOne", () => chain(doc));
    mock.method(Employee, "find", (filter) => chain((filter.manager?.$in || []).some((m) => String(m) === String(me._id)) ? [{ _id: report }] : []));
    const out = await run(addComment, {
      params: { id: String(doc._id) },
      body: { text: "Please add the figures" },
      user,
      employee: me,
      permissions: DEFAULT_ROLE_PERMISSIONS.manager,
    });
    assert.equal(out.status, 201);
  });

  test("an upload refused after the check removes the stored file", async () => {
    const store = createMemoryFileStore();
    store.put("task-attachments", "stored.pdf", "x");
    setFileStoreForTests(store);
    try {
      const doc = storedTask({ assignedTo: me._id, status: "Completed" });
      mock.method(TaskAssignment, "findOne", () => chain(doc));
      const out = await run(uploadAttachment, {
        params: { id: String(doc._id) },
        file: { filename: "stored.pdf", storageArea: "task-attachments", originalname: "plan.pdf", mimetype: "application/pdf", size: 1 },
        user,
        employee: me,
        permissions: employeePerms,
      });
      assert.equal(out.status, 400);
      assert.equal(await store.exists("task-attachments", "stored.pdf"), false);
    } finally {
      setFileStoreForTests(null);
    }
  });

  test("an accepted upload is listed and recorded", async () => {
    const doc = storedTask({ assignedTo: me._id });
    mock.method(TaskAssignment, "findOne", () => chain(doc));
    const out = await run(uploadAttachment, {
      params: { id: String(doc._id) },
      file: { path: "nowhere", filename: "abc.pdf", originalname: "plan.pdf", mimetype: "application/pdf", size: 10 },
      user,
      employee: me,
      permissions: employeePerms,
    });
    assert.equal(out.status, 201);
    assert.equal(doc.attachments[0].originalName, "plan.pdf");
    assert.equal(String(doc.attachments[0].uploadedBy), String(user._id));
    assert.equal(doc.activityHistory.at(-1).action, "attachment_added");
  });

  test("removing a file keeps its entry, marked removed", async () => {
    const fileId = id();
    const doc = storedTask({ assignedTo: me._id, attachments: [{ _id: fileId, originalName: "a.pdf", storedName: "zzz-not-there.pdf", uploadedBy: user._id, removedAt: null }] });
    mock.method(TaskAssignment, "findOne", () => chain(doc));
    const other = await run(removeAttachment, { params: { id: String(doc._id), attachmentId: String(fileId) }, user: { _id: id() }, employee: me, permissions: employeePerms });
    assert.equal(other.status, 403);
    const out = await run(removeAttachment, { params: { id: String(doc._id), attachmentId: String(fileId) }, user, employee: me, permissions: employeePerms });
    assert.equal(out.status, 200);
    assert.ok(doc.attachments[0].removedAt instanceof Date);
    assert.equal(doc.activityHistory.at(-1).action, "attachment_removed");
  });

  test("the stored file name is not sent to the client", () => {
    const task = new TaskAssignment({
      title: "t",
      assignedTo: id(),
      assignedBy: id(),
      dueDate: new Date(),
      attachments: [{ originalName: "a.pdf", storedName: "secret-uuid.pdf", mimeType: "application/pdf", size: 1, uploadedBy: id() }],
    });
    const json = task.toJSON();
    assert.equal(json.attachments[0].storedName, undefined);
    assert.equal(json.attachments[0].originalName, "a.pdf");
  });
});
