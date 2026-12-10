// Reminder jobs: DAR due / missing, task deadlines, policies not yet
// acknowledged, announcements that went live. Built, not scheduled; each
// reminder once (dedupe keys); every run recorded.
import { afterEach, describe, mock, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import mongoose from "mongoose";

import Employee from "../src/modules/employees/models/Employee.js";
import TaskAssignment from "../src/modules/tasks/models/TaskAssignment.js";
import Policy from "../src/modules/policies/models/Policy.js";
import PolicyAcknowledgement from "../src/modules/policies/models/PolicyAcknowledgement.js";
import Notification from "../src/modules/notifications/models/Notification.js";
import JobRun from "../src/modules/notifications/models/JobRun.js";
import {
  darReminder,
  darReminderKind,
  istDay,
  policyReminderBucket,
  taskReminder,
  taskReminderKind,
} from "../src/modules/notifications/jobs/reminderRules.js";
import * as jobs from "../src/modules/notifications/jobs/reminderJobs.js";
import { routeSource } from "./helpers/routeSource.js";

const oid = () => new mongoose.Types.ObjectId();
const chain = (value) => {
  const q = {};
  for (const m of ["select", "populate", "sort", "limit", "lean"]) q[m] = () => q;
  q.then = (resolve, reject) => Promise.resolve(value).then(resolve, reject);
  return q;
};
const istMidnight = (day) => new Date(`${day}T00:00:00+05:30`);

afterEach(() => mock.restoreAll());

describe("reminder rules", () => {
  test("DAR: due before the deadline, missing after; nothing otherwise", () => {
    assert.equal(darReminderKind("due"), "due");
    assert.equal(darReminderKind("draft"), "due");
    assert.equal(darReminderKind("missing"), "missing");
    for (const s of ["submitted", "approved", "revision", "rejected", "not_expected"]) assert.equal(darReminderKind(s), null);
    const r = darReminder({ userId: oid(), employeeId: oid(), date: "2026-12-06", kind: "due", deadline: new Date("2026-12-07T11:00:00+05:30") });
    assert.equal(r.type, "DAR_REMINDER_DUE");
    assert.match(r.message, /2026-12-06 is due by 11:00 am today/i);
    assert.equal(r.dedupeKey, "dar:2026-12-06:due");
  });

  test("tasks: due today or tomorrow, overdue before today (IST), never when completed", () => {
    const today = "2026-12-07";
    assert.equal(taskReminderKind({ dueDate: new Date("2026-12-07T00:00:00Z"), status: "Pending" }, today), "due_soon");
    assert.equal(taskReminderKind({ dueDate: new Date("2026-12-08T00:00:00Z"), status: "In Progress" }, today), "due_soon");
    assert.equal(taskReminderKind({ dueDate: new Date("2026-12-09T00:00:00Z"), status: "Pending" }, today), null);
    assert.equal(taskReminderKind({ dueDate: new Date("2026-12-06T00:00:00Z"), status: "On Hold" }, today), "overdue");
    assert.equal(taskReminderKind({ dueDate: new Date("2026-12-01T00:00:00Z"), status: "Completed" }, today), null);
    // 20:00 UTC on the 6th is 01:30 IST on the 7th: due today.
    assert.equal(istDay(new Date("2026-12-06T20:00:00Z")), "2026-12-07");
    const a = { _id: oid(), title: "Ship", dueDate: new Date("2026-12-06T00:00:00Z") };
    const r = taskReminder({ assignment: a, userId: oid(), kind: "overdue", today });
    assert.equal(r.type, "TASK_OVERDUE");
    assert.equal(r.dedupeKey, `task:${a._id}:2026-12-06:overdue`);
  });

  test("policies: after 2 days, then once every 7, from the later of publish and effective date", () => {
    const published = new Date("2026-12-01T06:00:00Z");
    assert.equal(policyReminderBucket({ publishedAt: published }, new Date("2026-12-02T06:00:00Z")), null);
    assert.equal(policyReminderBucket({ publishedAt: published }, new Date("2026-12-03T06:00:00Z")), 0);
    assert.equal(policyReminderBucket({ publishedAt: published }, new Date("2026-12-09T06:00:00Z")), 0);
    assert.equal(policyReminderBucket({ publishedAt: published }, new Date("2026-12-10T06:00:00Z")), 1);
    assert.equal(policyReminderBucket({ publishedAt: published, effectiveDate: new Date("2026-12-05T00:00:00Z") }, new Date("2026-12-06T06:00:00Z")), null);
  });
});

describe("jobs", () => {
  test("task deadlines: assignee and helpers with an active login, once each", async () => {
    const [assignee, helper, gone] = [oid(), oid(), oid()];
    const [uA, uH] = [oid(), oid()];
    const now = new Date("2026-12-07T04:00:00Z");
    let filter;
    mock.method(TaskAssignment, "find", (f) => {
      filter = f;
      return chain([
        { _id: oid(), title: "Due", status: "Pending", dueDate: istMidnight("2026-12-07"), assignedTo: assignee, helpers: [{ employee: helper }, { employee: gone }] },
        { _id: oid(), title: "Late", status: "In Progress", dueDate: istMidnight("2026-12-05"), assignedTo: assignee, helpers: [] },
      ]);
    });
    mock.method(Employee, "find", () => chain([{ _id: assignee, user: { _id: uA, isActive: true } }, { _id: helper, user: { _id: uH, isActive: true } }]));
    const sent = [];
    mock.method(jobs.jobDeps, "sendOnce", async (list) => {
      sent.push(...list);
      return list.length;
    });
    const out = await jobs.taskDeadlines({ now });
    assert.deepEqual(filter.status, { $ne: "Completed" });
    assert.equal(filter.dueDate.$lt.toISOString(), istMidnight("2026-12-09").toISOString());
    assert.deepEqual(sent.map((r) => [r.type, String(r.recipient)]), [
      ["TASK_DUE_SOON", String(uA)],
      ["TASK_DUE_SOON", String(uH)],
      ["TASK_OVERDUE", String(uA)],
    ]);
    assert.equal(out.sent, 3);
  });

  test("policy acks: only those in the audience who haven't acknowledged the current version", async () => {
    const now = new Date("2026-12-07T06:00:00Z");
    const [e1, e2, e3] = [oid(), oid(), oid()];
    const policy = { _id: oid(), title: "Leave", status: "Published", version: 2, publishedAt: new Date("2026-12-01T06:00:00Z"), audience: {} };
    mock.method(Policy, "find", () => chain([policy, { _id: oid(), title: "New", status: "Published", version: 1, publishedAt: new Date("2026-12-07T05:00:00Z") }]));
    mock.method(Employee, "find", () =>
      chain([
        { _id: e1, user: { _id: oid(), isActive: true } },
        { _id: e2, user: { _id: oid(), isActive: true } },
        { _id: e3, user: { _id: oid(), isActive: false } },
      ])
    );
    let ackFilter;
    mock.method(PolicyAcknowledgement, "find", (f) => {
      ackFilter = f;
      return chain([{ employee: e1 }]);
    });
    const sent = [];
    mock.method(jobs.jobDeps, "sendOnce", async (list) => {
      sent.push(...list);
      return list.length;
    });
    const out = await jobs.policyAcks({ now });
    assert.equal(ackFilter.version, 2);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].type, "POLICY_ACK_REMINDER");
    assert.equal(sent[0].dedupeKey, `policy:${policy._id}:v2:0`);
    assert.equal(out.sent, 1);
  });

  test("sendOnce: once per recipient and key; counts only new ones", async () => {
    const recipient = oid();
    let stored = [];
    mock.method(Notification, "find", (filter) => {
      const out = stored.filter((n) => filter.recipient.$in.includes(String(n.recipient)) && filter.dedupeKey.$in.includes(n.dedupeKey));
      return chain(out);
    });
    const inserted = [];
    mock.method(Notification, "insertMany", async (docs) => {
      inserted.push(...docs);
      stored = [...stored, ...docs];
      return docs;
    });
    const reminder = { recipientRole: "user", recipient, type: "DAR_REMINDER_DUE", title: "t", message: "m", dedupeKey: "dar:2026-12-06:due" };
    assert.equal(await jobs.sendOnce([reminder, reminder]), 1, "the same reminder twice in one list is sent once");
    assert.equal(inserted[0].category, "dar");
    assert.equal(await jobs.sendOnce([reminder]), 0, "a second run sends nothing new");
    assert.equal(inserted.length, 1);
  });

  test("runJob records the run, and a failure; unknown jobs are refused", async () => {
    const created = [];
    const updates = [];
    mock.method(JobRun, "create", async (doc) => {
      created.push(doc);
      return { _id: oid(), ...doc };
    });
    mock.method(JobRun, "updateOne", async (filter, update) => {
      updates.push(update.$set);
      return {};
    });
    const by = oid();
    const run = mock.method(jobs.JOBS["task-deadlines"], "run", async () => ({ checked: 2, sent: 1 }));
    const out = await jobs.runJob("task-deadlines", { by });
    assert.deepEqual(out.result, { checked: 2, sent: 1 });
    assert.deepEqual([created[0].job, String(created[0].by)], ["task-deadlines", String(by)]);
    assert.equal(updates[0].status, "done");
    assert.deepEqual(updates[0].result, { checked: 2, sent: 1 });

    run.mock.mockImplementation(async () => {
      throw new Error("database down");
    });
    await assert.rejects(jobs.runJob("task-deadlines", { by }), /database down/);
    assert.deepEqual([updates[1].status, updates[1].error], ["failed", "database down"]);
    await assert.rejects(jobs.runJob("nope"), (e) => e.statusCode === 404);
  });

  test("routes: the jobs need notification.jobs.run; nothing schedules them", () => {
    const routes = routeSource();
    assert.ok(routes.includes('r.get("/notifications/jobs", protect, requirePermission("notification.jobs.run"), notification.reminderJobs);'));
    assert.ok(routes.includes('r.post("/notifications/jobs/:job/run", protect, requirePermission("notification.jobs.run"), notification.runReminderJob);'));
    const app = fs.readFileSync(new URL("../src/app.js", import.meta.url), "utf8");
    assert.doesNotMatch(app, /reminderJobs|setInterval|cron/i);
  });
});
