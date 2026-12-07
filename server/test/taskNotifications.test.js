// Task notifications (tasks/services/taskNotifications.js): who hears
// about what, never the actor, and delivery through the controllers.
import { afterEach, describe, mock, test } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import { buildTaskNotifications, notifyTaskEvent } from "../src/modules/tasks/services/taskNotifications.js";
import { TASK_NOTIFICATION_TYPES } from "../src/modules/notifications/models/Notification.js";
import Notification from "../src/modules/notifications/models/Notification.js";
import Employee from "../src/modules/employees/models/Employee.js";
import { logger } from "../src/shared/utils/logger.js";

const id = () => new mongoose.Types.ObjectId();
const u = () => String(id());

const assignee = u();
const assigner = u();
const helperA = u();
const helperB = u();
const task = { _id: id(), title: "Quarterly report" };
const people = { assigneeUserId: assignee, assignerUserId: assigner, helperUserIds: [helperA, helperB], assigneeName: "Asha" };
const recipients = (list) => list.map((n) => String(n.recipient)).sort();

describe("task notifications", () => {
  afterEach(() => mock.restoreAll());

  test("assigned: the assignee, not for a self-assigned task", () => {
    const out = buildTaskNotifications({ event: "assigned", task, people, actorUserId: assigner, actorName: "Ravi" });
    assert.deepEqual(recipients(out), [assignee]);
    assert.equal(out[0].type, "TASK_ASSIGNED");
    assert.match(out[0].message, /Ravi assigned you "Quarterly report"/);
    assert.equal(out[0].link, `/tasks?task=${task._id}`);
    assert.equal(out[0].recipientRole, "user");
    assert.deepEqual(buildTaskNotifications({ event: "assigned", task: { ...task, isSelfAssigned: true }, people, actorUserId: assignee }), []);
  });

  test("status changed: the assigner and the assignee, never the actor", () => {
    const out = buildTaskNotifications({ event: "status_changed", task, people, actorUserId: assignee, extra: { fromStatus: "Pending", toStatus: "In Progress" } });
    assert.deepEqual(recipients(out), [assigner]);
    assert.match(out[0].message, /from Pending to In Progress/);
    const byHelper = buildTaskNotifications({ event: "status_changed", task, people, actorUserId: helperA, extra: { fromStatus: "In Progress", toStatus: "On Hold" } });
    assert.deepEqual(recipients(byHelper), [assignee, assigner].sort());
  });

  test("commented: everyone on the task except the author", () => {
    const out = buildTaskNotifications({ event: "commented", task, people, actorUserId: helperA, extra: { comment: "x".repeat(300) } });
    assert.deepEqual(recipients(out), [assignee, assigner, helperB].sort());
    assert.ok(out[0].message.endsWith("..."));
  });

  test("reopened: the assignee and the helpers", () => {
    const out = buildTaskNotifications({ event: "reopened", task, people, actorUserId: assigner, extra: { reason: "Numbers missing" } });
    assert.deepEqual(recipients(out), [assignee, helperA, helperB].sort());
    assert.match(out[0].message, /Numbers missing/);
  });

  test("helper added: the helper and the assignee, one each", () => {
    const out = buildTaskNotifications({ event: "helper_added", task, people: { ...people, newHelperUserId: helperB }, actorUserId: assigner });
    assert.deepEqual(recipients(out), [assignee, helperB].sort());
    assert.deepEqual([...new Set(out.map((n) => n.type))], ["TASK_HELPER_ADDED"]);
  });

  test("a self-assigned task's own status change notifies nobody", () => {
    const self = { ...people, assignerUserId: assignee, helperUserIds: [] };
    assert.deepEqual(buildTaskNotifications({ event: "status_changed", task, people: self, actorUserId: assignee, extra: {} }), []);
  });

  test("every type built is a Notification type", () => {
    const events = ["assigned", "status_changed", "commented", "reopened", "helper_added"];
    for (const event of events) {
      for (const n of buildTaskNotifications({ event, task, people: { ...people, newHelperUserId: helperB }, actorUserId: u(), extra: {} })) {
        assert.ok(TASK_NOTIFICATION_TYPES.includes(n.type), n.type);
      }
    }
  });

  test("delivery looks up the users and never throws", async () => {
    const assigneeEmployee = { _id: id(), user: { _id: id(), name: "Asha" }, personal: { firstName: "Asha" } };
    const q = { select: () => q, populate: () => q, lean: async () => [assigneeEmployee] };
    mock.method(Employee, "find", () => q);
    const inserted = [];
    mock.method(Notification, "insertMany", async (docs) => inserted.push(...docs));
    await notifyTaskEvent("assigned", { _id: id(), title: "T", assignedTo: assigneeEmployee._id, assignedBy: id(), helpers: [] }, { actorUser: { _id: id(), name: "HR" } });
    assert.equal(inserted.length, 1);
    assert.equal(String(inserted[0].recipient), String(assigneeEmployee.user._id));

    mock.method(Notification, "insertMany", async () => {
      throw new Error("down");
    });
    const errors = mock.method(logger, "error", () => {});
    await assert.doesNotReject(notifyTaskEvent("assigned", { _id: id(), title: "T", assignedTo: assigneeEmployee._id, assignedBy: id(), helpers: [] }, {}));
    assert.equal(errors.mock.callCount(), 1);
  });
});
