// Team help requests: who reviews, the flow, nobody acting on their own
// request, contributions and notifications (helpRequestRules,
// helpRequestNotifications and the controller with stubbed models).
import { afterEach, beforeEach, describe, mock, test } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import {
  assertCanCancel,
  assertCanCreate,
  assertCanReview,
  helpListFilter,
  helperDecision,
  helperProgress,
  needsReview,
  pickReviewer,
  reviewDecision,
  viewerActions,
} from "../src/modules/tasks/services/helpRequestRules.js";
import { buildHelpNotifications } from "../src/modules/tasks/services/helpRequestNotifications.js";
import {
  cancelHelpRequest,
  createHelpRequest,
  respondToHelpRequest,
  respondToManagerHelpRequest,
  updateHelpProgress,
} from "../src/modules/tasks/controllers/teamHelpRequest.js";
import TeamHelpRequest from "../src/modules/tasks/models/TeamHelpRequest.js";
import TaskAssignment from "../src/modules/tasks/models/TaskAssignment.js";
import Employee from "../src/modules/employees/models/Employee.js";
import Company from "../src/modules/organization/models/Company.js";
import Notification from "../src/modules/notifications/models/Notification.js";
import User from "../src/modules/users/models/User.js";
import Role from "../src/modules/users/models/Role.js";
import { HELP_NOTIFICATION_TYPES } from "../src/modules/notifications/models/Notification.js";
import { DEFAULT_ROLE_PERMISSIONS } from "../src/modules/users/permissionDefaults.js";

const id = () => new mongoose.Types.ObjectId();

const chain = (value) => {
  const q = {
    populate: () => q,
    select: () => q,
    sort: () => q,
    limit: () => q,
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

// People: boss manages requester and teammate; other manages outsider.
const boss = { _id: id(), user: id(), employmentStatus: "active" };
const other = { _id: id(), user: id(), employmentStatus: "active" };
const requester = { _id: id(), user: id(), manager: boss._id, employmentStatus: "active", company: id() };
const teammate = { _id: id(), user: id(), manager: boss._id, employmentStatus: "active" };
const outsider = { _id: id(), user: id(), manager: other._id, employmentStatus: "active" };

describe("help request rules", () => {
  test("review: a helper under another manager, or the company says always", () => {
    assert.equal(needsReview({ requester, helper: teammate }), false);
    assert.equal(needsReview({ requester, helper: teammate, alwaysReview: true }), true);
    assert.equal(needsReview({ requester, helper: outsider }), true);
    assert.equal(needsReview({ requester: { manager: null }, helper: { manager: null } }), true);
  });

  test("the reviewer is the helper's manager, else HR", () => {
    assert.deepEqual(pickReviewer({ requester, helper: outsider, helperManager: other, managerCanReview: true }), { userId: other.user, employeeId: other._id });
    assert.equal(pickReviewer({ requester, helper: outsider, helperManager: other, managerCanReview: false }), null);
    assert.equal(pickReviewer({ requester, helper: outsider, helperManager: null, managerCanReview: true }), null);
    assert.equal(pickReviewer({ requester, helper: outsider, helperManager: { ...other, employmentStatus: "exited" }, managerCanReview: true }), null);
    // The helper's manager is the requester: they can't review their own request.
    assert.equal(pickReviewer({ requester: boss, helper: teammate, helperManager: boss, managerCanReview: true }), null);
  });

  test("creating: the assignee of an open task asks someone else", () => {
    const task = { isActive: true, status: "In Progress", assignedTo: requester._id, helpers: [] };
    assert.doesNotThrow(() => assertCanCreate({ requester, helper: outsider, task }));
    assert.throws(() => assertCanCreate({ requester, helper: requester, task }), /yourself/);
    assert.throws(() => assertCanCreate({ requester: teammate, helper: outsider, task }), (e) => e.statusCode === 404);
    assert.throws(() => assertCanCreate({ requester, helper: outsider, task: { ...task, status: "Completed" } }), /completed task/);
    assert.throws(() => assertCanCreate({ requester, helper: { ...outsider, employmentStatus: "exited" }, task }), /active or probation/);
    assert.throws(() => assertCanCreate({ requester, helper: outsider, task: { ...task, helpers: [{ employee: outsider._id }] } }), (e) => e.statusCode === 409);
  });

  test("the helper accepts (to review, or straight to approved) or declines", () => {
    const pending = { helper: outsider._id, status: "Pending Helper", reviewRequired: true };
    assert.deepEqual(helperDecision({ request: pending, employee: outsider, decision: "accepted" }), { toStatus: "Pending Manager", action: "accepted" });
    assert.deepEqual(helperDecision({ request: { ...pending, reviewRequired: false }, employee: outsider, decision: "accepted" }), { toStatus: "Approved", action: "accepted" });
    assert.deepEqual(helperDecision({ request: pending, employee: outsider, decision: "declined" }), { toStatus: "Declined by Helper", action: "declined" });
    assert.throws(() => helperDecision({ request: pending, employee: teammate, decision: "accepted" }), (e) => e.statusCode === 404);
    assert.throws(() => helperDecision({ request: { ...pending, status: "Approved" }, employee: outsider, decision: "accepted" }), (e) => e.statusCode === 409);
  });

  test("review: the reviewer or HR in their place; never the requester or the helper", () => {
    const request = { requestedBy: requester._id, helper: outsider._id, manager: other.user, status: "Pending Manager" };
    assert.deepEqual(assertCanReview({ request, user: { _id: other.user }, employee: other, isHr: false }), { viaFallback: false });
    assert.throws(() => assertCanReview({ request, user: { _id: boss.user }, employee: boss, isHr: false }), /assigned to you/);
    assert.deepEqual(assertCanReview({ request, user: { _id: id() }, employee: null, isHr: true }), { viaFallback: true });
    assert.deepEqual(assertCanReview({ request: { ...request, manager: null }, user: { _id: id() }, employee: null, isHr: true }), { viaFallback: true });
    assert.throws(() => assertCanReview({ request: { ...request, manager: null }, user: { _id: boss.user }, employee: boss, isHr: false }), /Only HR/);
    // An HR requester or helper still can't review it.
    assert.throws(() => assertCanReview({ request, user: { _id: id() }, employee: requester, isHr: true }), /you made or are helping on/);
    assert.throws(() => assertCanReview({ request, user: { _id: id() }, employee: outsider, isHr: true }), /you made or are helping on/);
    assert.deepEqual(reviewDecision({ request, decision: "approved" }), { toStatus: "Approved", action: "approved" });
    assert.throws(() => reviewDecision({ request: { ...request, status: "Approved" }, decision: "approved" }), (e) => e.statusCode === 409);
  });

  test("progress by the helper only; 100 completes", () => {
    const request = { helper: outsider._id, status: "Approved" };
    assert.deepEqual(helperProgress({ request, employee: outsider, progress: 30 }), { toStatus: "In Progress", action: "started" });
    assert.deepEqual(helperProgress({ request: { ...request, status: "In Progress" }, employee: outsider, progress: 60 }), { toStatus: "In Progress", action: "progress" });
    assert.deepEqual(helperProgress({ request: { ...request, status: "In Progress" }, employee: outsider, progress: 100 }), { toStatus: "Completed", action: "completed" });
    assert.throws(() => helperProgress({ request, employee: requester, progress: 30 }), (e) => e.statusCode === 403);
    assert.throws(() => helperProgress({ request: { ...request, status: "Pending Manager" }, employee: outsider, progress: 30 }), (e) => e.statusCode === 409);
  });

  test("cancel: the requester, while open", () => {
    assert.doesNotThrow(() => assertCanCancel({ request: { requestedBy: requester._id, status: "In Progress" }, employee: requester }));
    assert.throws(() => assertCanCancel({ request: { requestedBy: requester._id, status: "Completed" }, employee: requester }), (e) => e.statusCode === 409);
    assert.throws(() => assertCanCancel({ request: { requestedBy: requester._id, status: "Approved" }, employee: outsider }), (e) => e.statusCode === 403);
  });

  test("viewer actions: what each person may do, never on their own request", () => {
    const request = { requestedBy: { _id: requester._id }, helper: { _id: outsider._id }, manager: { _id: other.user }, status: "Pending Manager" };
    assert.equal(viewerActions({ request, user: { _id: other.user }, employee: other, canReview: true }).canManagerRespond, true);
    assert.equal(viewerActions({ request, user: { _id: id() }, employee: null, canReview: true, isHr: true }).canManagerRespond, true);
    assert.equal(viewerActions({ request, user: { _id: id() }, employee: requester, canReview: true, isHr: true }).canManagerRespond, false);
    assert.equal(viewerActions({ request, user: { _id: id() }, employee: requester }).canCancel, true);
    const working = { ...request, status: "In Progress" };
    assert.equal(viewerActions({ request: working, user: { _id: id() }, employee: outsider }).canProgress, true);
    assert.equal(viewerActions({ request: working, user: { _id: other.user }, employee: other, canReview: true }).canRevoke, true);
    assert.equal(viewerActions({ request: { ...request, status: "Pending Helper" }, user: { _id: id() }, employee: outsider }).canHelperRespond, true);
  });

  test("listing: own (made, helping, reviewing) unless organisation scope", () => {
    const user = { _id: id() };
    const mine = helpListFilter({ isOrg: false, employee: requester, user });
    assert.equal(mine.$or.length, 3);
    assert.deepEqual(helpListFilter({ isOrg: true, employee: null, user }), {});
    assert.deepEqual(helpListFilter({ isOrg: false, employee: requester, user, view: "helping" }), { helper: requester._id });
    assert.deepEqual(helpListFilter({ isOrg: true, employee: null, user, view: "reviewing" }).$or, [{ manager: user._id }, { manager: null, reviewRequired: true }]);
    assert.throws(() => helpListFilter({ isOrg: false, employee: requester, user, view: "x" }), /View must be/);
  });
});

describe("help request notifications", () => {
  const people = { requesterUserId: String(id()), requesterName: "Asha", helperUserId: String(id()), helperName: "Ravi", reviewerUserId: String(id()) };
  const request = { _id: id(), task: id(), status: "Pending Manager", progress: 40 };
  const to = (list) => list.map((n) => (n.recipientRole === "hr" ? "hr" : String(n.recipient))).sort();

  test("each step tells the right people, never the actor", () => {
    assert.deepEqual(to(buildHelpNotifications({ event: "created", request, people, actorUserId: people.requesterUserId })), [people.helperUserId]);
    assert.deepEqual(to(buildHelpNotifications({ event: "accepted", request, people, actorUserId: people.helperUserId })), [people.requesterUserId, people.reviewerUserId].sort());
    assert.deepEqual(to(buildHelpNotifications({ event: "accepted", request: { ...request, status: "Approved" }, people, actorUserId: people.helperUserId })), [people.requesterUserId]);
    assert.deepEqual(to(buildHelpNotifications({ event: "accepted", request, people: { ...people, reviewerUserId: null }, actorUserId: people.helperUserId })), ["hr", people.requesterUserId].sort());
    assert.deepEqual(to(buildHelpNotifications({ event: "approved", request, people, actorUserId: people.reviewerUserId })), [people.requesterUserId, people.helperUserId].sort());
    assert.deepEqual(to(buildHelpNotifications({ event: "progress", request, people, actorUserId: people.helperUserId })), [people.requesterUserId]);
    assert.deepEqual(to(buildHelpNotifications({ event: "cancelled", request: { ...request, waitedForReview: true }, people, actorUserId: people.requesterUserId })), [people.helperUserId, people.reviewerUserId].sort());
    assert.deepEqual(to(buildHelpNotifications({ event: "revoked", request, people, actorUserId: people.reviewerUserId })), [people.requesterUserId, people.helperUserId].sort());
    for (const event of ["created", "accepted", "declined", "approved", "rejected", "progress", "completed", "cancelled", "revoked"]) {
      for (const n of buildHelpNotifications({ event, request, people, actorUserId: null })) assert.ok(HELP_NOTIFICATION_TYPES.includes(n.type), n.type);
    }
  });
});

describe("help request controller", () => {
  const sent = [];
  beforeEach(() => {
    sent.length = 0;
    mock.method(Notification, "insertMany", async (docs) => sent.push(...docs));
    mock.method(Role, "aggregate", async () => []);
  });
  afterEach(() => mock.restoreAll());

  const userOf = (employee) => ({ _id: employee.user || id() });

  // A stored request whose conditional update applies $set / $push.
  const stubRequests = (doc) => {
    mock.method(TeamHelpRequest, "findById", (value) => (String(value) === String(doc._id) ? Object.assign(chain(doc), doc) : chain(null)));
    mock.method(TeamHelpRequest, "findOneAndUpdate", async (filter, update) => {
      if (!filter.status.$in.includes(doc.status)) return null;
      Object.entries(update.$set || {}).forEach(([key, value]) => {
        if (!key.includes(".")) doc[key] = value;
      });
      doc.history = [...(doc.history || []), update.$push.history];
      if (update.$push.contributions) doc.contributions = [...(doc.contributions || []), update.$push.contributions];
      return doc;
    });
  };
  const stubPeople = () => mock.method(Employee, "find", () => chain([requester, teammate, outsider].map((p) => ({ ...p, user: { _id: p.user, name: "P" } }))));

  test("creating within the team: no review needed; across teams: the helper's manager reviews", async () => {
    const task = { _id: id(), title: "Report", isActive: true, status: "In Progress", assignedTo: requester._id, helpers: [] };
    const created = [];
    mock.method(TaskAssignment, "findById", async () => task);
    mock.method(Employee, "findById", (value) => {
      const all = [teammate, outsider, other, boss];
      const found = all.find((p) => String(p._id) === String(value)) || null;
      return Object.assign(chain(found), { then: (r, j) => Promise.resolve(found).then(r, j) });
    });
    mock.method(Company, "findById", () => chain({ helpRequestAlwaysReview: false }));
    mock.method(User, "findById", () => chain({ _id: other.user, role: "manager", roles: [], isActive: true }));
    mock.method(TeamHelpRequest, "exists", async () => null);
    mock.method(TeamHelpRequest, "create", async (doc) => {
      created.push(doc);
      return { _id: id(), ...doc };
    });
    mock.method(TeamHelpRequest, "findById", () => chain({}));
    stubPeople();

    const base = { user: userOf(requester), employee: requester, permissions: DEFAULT_ROLE_PERMISSIONS.employee };
    const same = await run(createHelpRequest, { ...base, body: { taskId: String(task._id), helperId: String(teammate._id), reason: "Need a second pair of eyes" } });
    assert.equal(same.status, 201, same.body.message);
    assert.equal(created[0].reviewRequired, false);
    assert.equal(created[0].manager, null);
    assert.equal(created[0].history[0].action, "created");

    const across = await run(createHelpRequest, { ...base, body: { taskId: String(task._id), helperId: String(outsider._id), reason: "Need someone from finance" } });
    assert.equal(across.status, 201, across.body.message);
    assert.equal(created[1].reviewRequired, true);
    assert.equal(String(created[1].manager), String(other.user));
  });

  test("the company setting makes every request reviewed", async () => {
    const task = { _id: id(), title: "Report", isActive: true, status: "Pending", assignedTo: requester._id, helpers: [] };
    const created = [];
    mock.method(TaskAssignment, "findById", async () => task);
    mock.method(Employee, "findById", (value) => chain([teammate, boss].find((p) => String(p._id) === String(value)) || null));
    mock.method(Company, "findById", () => chain({ helpRequestAlwaysReview: true }));
    mock.method(User, "findById", () => chain({ _id: boss.user, role: "manager", roles: [], isActive: true }));
    mock.method(TeamHelpRequest, "exists", async () => null);
    mock.method(TeamHelpRequest, "create", async (doc) => {
      created.push(doc);
      return { _id: id(), ...doc };
    });
    mock.method(TeamHelpRequest, "findById", () => chain({}));
    stubPeople();
    const out = await run(createHelpRequest, {
      user: userOf(requester),
      employee: requester,
      permissions: DEFAULT_ROLE_PERMISSIONS.employee,
      body: { taskId: String(task._id), helperId: String(teammate._id), reason: "Always reviewed here" },
    });
    assert.equal(out.status, 201, out.body.message);
    assert.equal(created[0].reviewRequired, true);
    assert.equal(String(created[0].manager), String(boss.user));
  });

  test("accepting without review approves and adds the helper to the task", async () => {
    const doc = { _id: id(), task: id(), requestedBy: requester._id, helper: teammate._id, status: "Pending Helper", reviewRequired: false, manager: null, history: [] };
    stubRequests(doc);
    stubPeople();
    const pushes = [];
    mock.method(TaskAssignment, "updateOne", async (filter, update) => {
      pushes.push(update);
      return { matchedCount: 1 };
    });
    const out = await run(respondToHelpRequest, { params: { id: String(doc._id) }, body: { decision: "accept" }, user: userOf(teammate), employee: teammate, permissions: [] });
    assert.equal(out.status, 200, out.body.message);
    assert.equal(doc.status, "Approved");
    assert.equal(String(pushes[0].$push.helpers.employee), String(teammate._id));
    assert.deepEqual(doc.history.map((h) => [h.fromStatus, h.toStatus]), [["Pending Helper", "Approved"]]);
    assert.ok(sent.some((n) => n.type === "HELP_ACCEPTED"));
  });

  test("the reviewer approves; the requester can't approve their own", async () => {
    const doc = { _id: id(), task: id(), requestedBy: requester._id, helper: outsider._id, status: "Pending Manager", reviewRequired: true, manager: other.user, history: [] };
    stubRequests(doc);
    stubPeople();
    mock.method(TaskAssignment, "updateOne", async () => ({ matchedCount: 1 }));

    const own = await run(respondToManagerHelpRequest, { params: { id: String(doc._id) }, body: { decision: "approved" }, user: userOf(requester), employee: requester, permissions: DEFAULT_ROLE_PERMISSIONS.hr });
    assert.equal(own.status, 403);

    const out = await run(respondToManagerHelpRequest, { params: { id: String(doc._id) }, body: { decision: "approved", note: "Go ahead" }, user: { _id: other.user }, employee: other, permissions: DEFAULT_ROLE_PERMISSIONS.manager });
    assert.equal(out.status, 200, out.body.message);
    assert.equal(doc.status, "Approved");
    assert.equal(doc.history.at(-1).viaFallback, false);
    assert.ok(sent.some((n) => n.type === "HELP_APPROVED"));
  });

  test("HR approves in place of a reviewer (recorded as fallback)", async () => {
    const doc = { _id: id(), task: id(), requestedBy: requester._id, helper: outsider._id, status: "Pending Manager", reviewRequired: true, manager: null, history: [] };
    stubRequests(doc);
    stubPeople();
    mock.method(TaskAssignment, "updateOne", async () => ({ matchedCount: 1 }));
    const out = await run(respondToManagerHelpRequest, { params: { id: String(doc._id) }, body: { decision: "rejected" }, user: { _id: id() }, employee: null, permissions: DEFAULT_ROLE_PERMISSIONS.hr });
    assert.equal(out.status, 200, out.body.message);
    assert.equal(doc.status, "Rejected by Manager");
    assert.equal(doc.history.at(-1).viaFallback, true);
  });

  test("the helper's progress is their contribution; 100 completes", async () => {
    const doc = { _id: id(), task: id(), requestedBy: requester._id, helper: outsider._id, status: "Approved", manager: other.user, history: [], contributions: [] };
    stubRequests(doc);
    stubPeople();
    const first = await run(updateHelpProgress, { params: { id: String(doc._id) }, body: { progress: 40, hours: 1.5, note: "Reviewed the numbers" }, user: userOf(outsider), employee: outsider, permissions: [] });
    assert.equal(first.status, 200, first.body.message);
    assert.equal(doc.status, "In Progress");
    const done = await run(updateHelpProgress, { params: { id: String(doc._id) }, body: { progress: 100 }, user: userOf(outsider), employee: outsider, permissions: [] });
    assert.equal(done.status, 200);
    assert.equal(doc.status, "Completed");
    assert.deepEqual(doc.contributions.map((c) => [c.progress, c.hours]), [[40, 1.5], [100, 0]]);
    assert.deepEqual(doc.history.map((h) => h.action), ["started", "completed"]);
    assert.ok(sent.some((n) => n.type === "HELP_COMPLETED"));
  });

  test("cancelling approved help removes the helper from the task", async () => {
    const doc = { _id: id(), task: id(), requestedBy: requester._id, helper: outsider._id, status: "In Progress", manager: other.user, history: [] };
    stubRequests(doc);
    stubPeople();
    const pulls = [];
    mock.method(TaskAssignment, "updateOne", async (filter, update) => {
      pulls.push(update);
      return { matchedCount: 1 };
    });
    const other2 = await run(cancelHelpRequest, { params: { id: String(doc._id) }, user: userOf(outsider), employee: outsider, permissions: [] });
    assert.equal(other2.status, 403);
    const out = await run(cancelHelpRequest, { params: { id: String(doc._id) }, user: userOf(requester), employee: requester, permissions: [] });
    assert.equal(out.status, 200, out.body.message);
    assert.equal(doc.status, "Cancelled");
    assert.ok(pulls[0].$pull.helpers);
  });
});
