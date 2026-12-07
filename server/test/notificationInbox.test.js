// Security: every notification endpoint returns and updates only the
// signed-in user's own notifications (plus the shared HR inbox for users
// with notification.read). The controllers run against an in-memory store
// that applies the filters they send, so a missing or wrong filter shows.
// No database access.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import mongoose from "mongoose";

import Notification from "../src/modules/notifications/models/Notification.js";
import { getNotifications, inboxFilter, markNotificationRead } from "../src/modules/notifications/controllers/notification.js";

const id = () => new mongoose.Types.ObjectId();
const same = (a, b) => (a === null || b === null || a === undefined || b === undefined ? a == b : String(a) === String(b));

// The subset of MongoDB filters the controllers use: equality (ids by
// value, null), $or, and nothing else (anything unknown fails the test).
const matches = (doc, filter) =>
  Object.entries(filter).every(([key, value]) => {
    if (key === "$or") return value.some((part) => matches(doc, part));
    if (key.startsWith("$")) throw new Error(`Unsupported operator ${key}`);
    if (value && typeof value === "object" && !(value instanceof mongoose.Types.ObjectId)) throw new Error(`Unsupported condition on ${key}`);
    return same(doc[key] ?? null, value ?? null);
  });

const userA = { _id: id(), role: "employee" };
const userB = { _id: id(), role: "manager" };
const hr1 = { _id: id(), role: "hr" };
const hr2 = { _id: id(), role: "hr" };
const HR_PERMISSIONS = ["notification.read", "notification.update"];

let store;
const seed = () => {
  store = [
    { _id: id(), name: "A-leave", recipientRole: "user", recipient: userA._id, isRead: false },
    { _id: id(), name: "B-leave", recipientRole: "user", recipient: userB._id, isRead: false },
    { _id: id(), name: "HR-shared", recipientRole: "hr", recipient: null, isRead: false },
    { _id: id(), name: "HR1-expiry", recipientRole: "hr", recipient: hr1._id, isRead: false },
  ];
};

const originals = {};
before(() => {
  for (const name of ["find", "countDocuments", "findOneAndUpdate"]) originals[name] = Notification[name];
  const chain = (result) => {
    const query = { populate: () => query, sort: () => query, limit: () => query, lean: () => Promise.resolve(result) };
    return query;
  };
  Notification.find = (filter) => chain(store.filter((doc) => matches(doc, filter)).map((doc) => ({ ...doc })));
  Notification.countDocuments = (filter) => Promise.resolve(store.filter((doc) => matches(doc, filter)).length);
  Notification.findOneAndUpdate = (filter, update) => {
    const doc = store.find((item) => matches(item, filter));
    if (doc) Object.assign(doc, update.$set);
    return chain(doc ? { ...doc } : null);
  };
});
after(() => Object.assign(Notification, originals));

const call = async (handler, { user, permissions = [], params = {}, query = {} }) => {
  const res = {
    statusCode: 200,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };
  let error = null;
  await handler({ user, permissions, params, query }, res, (err) => {
    error = err;
  });
  if (error) throw error;
  return res;
};

const names = (res) => res.body.notifications.map((n) => n.name).sort();

describe("GET /notifications returns only the user's own", () => {
  before(seed);

  test("an employee sees only notifications addressed to them", async () => {
    const res = await call(getNotifications, { user: userA });
    assert.deepEqual(names(res), ["A-leave"]);
    assert.equal(res.body.unreadCount, 1);
    assert.equal(res.body.totalCount, 1);
  });

  test("a manager sees only theirs", async () => {
    assert.deepEqual(names(await call(getNotifications, { user: userB })), ["B-leave"]);
  });

  test("a role name alone doesn't open the HR inbox; notification.read does", async () => {
    assert.deepEqual(names(await call(getNotifications, { user: hr2 })), []);
    assert.deepEqual(names(await call(getNotifications, { user: hr2, permissions: HR_PERMISSIONS })), ["HR-shared"]);
  });

  test("HR sees the shared inbox and their own, not another HR user's", async () => {
    assert.deepEqual(names(await call(getNotifications, { user: hr1, permissions: HR_PERMISSIONS })), ["HR-shared", "HR1-expiry"]);
  });
});

describe("PATCH /notifications/:id/read updates only the user's own", () => {
  before(seed);
  const byName = (name) => store.find((doc) => doc.name === name);

  test("someone else's notification: 404 and unchanged", async () => {
    const res = await call(markNotificationRead, { user: userA, params: { id: String(byName("B-leave")._id) } });
    assert.equal(res.statusCode, 404);
    assert.equal(byName("B-leave").isRead, false);
  });

  test("the shared HR inbox without notification.read: 404 and unchanged", async () => {
    const res = await call(markNotificationRead, { user: userA, params: { id: String(byName("HR-shared")._id) } });
    assert.equal(res.statusCode, 404);
    assert.equal(byName("HR-shared").isRead, false);
    const other = await call(markNotificationRead, { user: hr2, permissions: HR_PERMISSIONS, params: { id: String(byName("HR1-expiry")._id) } });
    assert.equal(other.statusCode, 404, "another HR user's addressed notification");
    assert.equal(byName("HR1-expiry").isRead, false);
  });

  test("their own: marked read", async () => {
    const res = await call(markNotificationRead, { user: userA, params: { id: String(byName("A-leave")._id) } });
    assert.equal(res.statusCode, 200);
    assert.equal(byName("A-leave").isRead, true);
    assert.equal(byName("B-leave").isRead, false);
  });

  test("an invalid id is rejected before any query", async () => {
    assert.equal((await call(markNotificationRead, { user: userA, params: { id: "abc" } })).statusCode, 400);
  });
});

describe("inbox filter and routes", () => {
  test("no user, no filter: refused rather than matching everything", () => {
    assert.throws(() => inboxFilter(undefined), (error) => error.statusCode === 401);
    assert.throws(() => inboxFilter({}), (error) => error.statusCode === 401);
  });

  test("every notification route requires a signed-in user and takes no user id from the request", () => {
    const routes = fs.readFileSync(new URL("../src/routes/index.js", import.meta.url), "utf8").replace(/\r\n/g, "\n");
    const notificationRoutes = [...routes.matchAll(/r\.(get|post|patch|put)\(\s*"(\/notifications[^"]*)",([^;]*?)\);/g)];
    assert.deepEqual(notificationRoutes.map((match) => `${match[1]} ${match[2]}`), ["get /notifications", "get /notifications/preferences", "put /notifications/preferences", "get /notifications/jobs", "post /notifications/jobs/:job/run", "patch /notifications/:id/read"]);
    for (const match of notificationRoutes) assert.match(match[3], /^\s*protect,/);
    const controller = fs.readFileSync(new URL("../src/modules/notifications/controllers/notification.js", import.meta.url), "utf8");
    assert.doesNotMatch(controller, /req\.(body|query)\.(recipient|user)/);
  });
});
