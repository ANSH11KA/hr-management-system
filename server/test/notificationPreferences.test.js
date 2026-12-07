// Notification preferences: per category email on or off, payslip email
// locked on, history of every change, used by the email channel.
import { afterEach, describe, mock, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import mongoose from "mongoose";

import NotificationPreference from "../src/modules/notifications/models/NotificationPreference.js";
import { CATEGORY_KEYS } from "../src/modules/notifications/services/notificationCategories.js";
import { preferenceChanges, preferenceView, preferencesFor, savePreferences } from "../src/modules/notifications/services/notificationPreferences.js";

const oid = () => new mongoose.Types.ObjectId();
const chain = (value) => {
  const q = {};
  for (const m of ["select", "lean", "sort"]) q[m] = () => q;
  q.then = (resolve, reject) => Promise.resolve(value).then(resolve, reject);
  return q;
};

afterEach(() => mock.restoreAll());

describe("preferences", () => {
  test("the view lists every category; in-app always on; defaults until changed", () => {
    const view = preferenceView({ leave: { email: false } });
    assert.deepEqual(view.map((c) => c.key), [...CATEGORY_KEYS]);
    assert.ok(view.every((c) => c.inApp === true));
    assert.equal(view.find((c) => c.key === "leave").email, false);
    assert.equal(view.find((c) => c.key === "tasks").email, true);
    assert.equal(view.find((c) => c.key === "payslip").emailLocked, true);
  });

  test("changes: only real ones; unknown, non-boolean and locked-off are refused", () => {
    assert.deepEqual(preferenceChanges({ leave: { email: false }, tasks: { email: true } }, {}), { leave: { email: false } });
    assert.throws(() => preferenceChanges({ nope: { email: true } }), /Unknown notification category/);
    assert.throws(() => preferenceChanges({ leave: { email: "no" } }), /true or false/);
    assert.throws(() => preferenceChanges({ payslip: { email: false } }), /can't be switched off/);
    assert.throws(() => preferenceChanges(null), (e) => e.statusCode === 400);
  });

  test("saving records who changed what in the history; nothing to change writes nothing", async () => {
    const user = oid();
    mock.method(NotificationPreference, "findOne", () => chain({ categories: { leave: { email: false } } }));
    const updates = [];
    mock.method(NotificationPreference, "updateOne", async (filter, update, options) => updates.push({ filter, update, options }));
    const out = await savePreferences(user, { leave: { email: false }, dar: { email: false } });
    assert.deepEqual(out.changed, ["dar"]);
    assert.equal(updates.length, 1);
    assert.deepEqual(updates[0].update.$set, { "categories.dar": { email: false } });
    assert.deepEqual(updates[0].update.$push.history.changes, { dar: { email: false } });
    assert.equal(String(updates[0].update.$push.history.by), String(user));
    assert.equal(updates[0].options.upsert, true);
    await savePreferences(user, { leave: { email: false } });
    assert.equal(updates.length, 1);
  });

  test("the email channel reads stored preferences per user", async () => {
    const [a, b] = [oid(), oid()];
    mock.method(NotificationPreference, "find", () => chain([{ user: a, categories: { leave: { email: false } } }]));
    const map = await preferencesFor([a, b]);
    assert.deepEqual(map.get(String(a)), { leave: { email: false } });
    assert.equal(map.get(String(b)), undefined);
  });

  test("routes: own settings only, behind notification.own.read", () => {
    const routes = fs.readFileSync(new URL("../src/routes/index.js", import.meta.url), "utf8");
    assert.match(routes, /r\.get\("\/notifications\/preferences", protect, requirePermission\("notification\.own\.read"\)/);
    assert.match(routes, /r\.put\("\/notifications\/preferences", protect, requirePermission\("notification\.own\.read"\)/);
  });
});
