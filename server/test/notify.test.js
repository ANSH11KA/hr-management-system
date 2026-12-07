// The notification service: one notify() for every module, categories,
// other channels that never block the in-app copy.
import { afterEach, describe, mock, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import mongoose from "mongoose";

import Notification from "../src/modules/notifications/models/Notification.js";
import { CATEGORY_KEYS, categoryOf } from "../src/modules/notifications/services/notificationCategories.js";
import { channels, notify, notifyOnce } from "../src/modules/notifications/services/notify.js";
import { DEFAULT_ROLE_PERMISSIONS } from "../src/modules/users/permissionDefaults.js";
import { routeSource } from "./helpers/routeSource.js";
import { logger } from "../src/shared/utils/logger.js";

const oid = () => new mongoose.Types.ObjectId();
const item = (fields = {}) => ({ recipientRole: "user", recipient: oid(), type: "TASK_ASSIGNED", title: "Task", message: "A task", ...fields });

afterEach(() => {
  mock.restoreAll();
  channels.external.length = 0;
});

describe("categories", () => {
  test("every notification type has a category other than 'general'", () => {
    for (const type of Notification.schema.path("type").enumValues) assert.notEqual(categoryOf(type), "general", type);
    assert.equal(categoryOf("SOMETHING_NEW"), "general");
  });

  test("the model stores the category, set from the type when not given", async () => {
    const doc = new Notification(item({ type: "LEAVE_APPROVED" }));
    await doc.validate();
    assert.equal(doc.category, "leave");
    assert.ok(CATEGORY_KEYS.includes(doc.category));
  });
});

describe("notify()", () => {
  test("stamps the category, stores in-app copies, then the other channels get the stored ones", async () => {
    const inserted = [];
    mock.method(Notification, "insertMany", async (items) => {
      inserted.push(...items);
      return items.map((i) => ({ ...i, _id: oid() }));
    });
    const seen = [];
    channels.external.push(async (stored) => seen.push(...stored));
    const out = await notify([item(), null, item({ type: "DAR_APPROVED", category: "dar" })]);
    assert.equal(out.length, 2);
    assert.deepEqual(inserted.map((i) => i.category), ["tasks", "dar"]);
    assert.equal(seen.length, 2);
    assert.ok(seen[0]._id);
  });

  test("nothing to send: no insert", async () => {
    const insert = mock.method(Notification, "insertMany", async () => []);
    assert.deepEqual(await notify([]), []);
    assert.equal(insert.mock.callCount(), 0);
  });

  test("a failing channel never undoes or blocks the in-app copy", async () => {
    mock.method(Notification, "insertMany", async (items) => items);
    mock.method(logger, "error", () => {});
    channels.external.push(async () => {
      throw new Error("SMTP down");
    });
    const out = await notify([item()]);
    assert.equal(out.length, 1);
  });

  test("notifyOnce: other channels only when it was created now", async () => {
    let calls = 0;
    channels.external.push(async () => {
      calls += 1;
    });
    mock.method(Notification, "findOneAndUpdate", async (filter, update) => ({ value: { _id: oid(), ...update.$setOnInsert }, lastErrorObject: { updatedExisting: false } }));
    const first = await notifyOnce({ type: "LATE_ARRIVAL" }, item({ type: "LATE_ARRIVAL", recipientRole: "hr", recipient: null }));
    assert.equal(first.created, true);
    assert.equal(first.notification.category, "attendance");
    mock.method(Notification, "findOneAndUpdate", async () => ({ value: { _id: oid() }, lastErrorObject: { updatedExisting: true } }));
    const again = await notifyOnce({ type: "LATE_ARRIVAL" }, item({ type: "LATE_ARRIVAL" }));
    assert.equal(again.created, false);
    assert.equal(calls, 1);
  });
});

describe("every module goes through notify()", () => {
  const files = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(path.join(dir, e.name)) : e.name.endsWith(".js") ? [path.join(dir, e.name)] : []));
  const src = new URL("../src/modules", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");

  test("no direct inserts of notifications outside the service", () => {
    const offenders = files(src)
      .filter((file) => !file.includes(`notifications${path.sep}services`))
      .filter((file) => /Notification\.(insertMany|create)\(|Notification\.findOneAndUpdate\([^)]*\$setOnInsert/.test(fs.readFileSync(file, "utf8")));
    assert.deepEqual(offenders, []);
  });

  test("the bell routes need notification.own.read, which every default role has", () => {
    const routes = routeSource();
    for (const p of ["/notifications", "/notifications/:id/read"]) {
      assert.match(routes, new RegExp(`"${p.replace(/[/:]/g, (c) => `\\${c}`)}",\\s*protect,\\s*requirePermission\\("notification\\.own\\.read"\\)`));
    }
    for (const role of ["hr", "manager", "employee"]) assert.ok(DEFAULT_ROLE_PERMISSIONS[role].includes("notification.own.read"), role);
  });
});
