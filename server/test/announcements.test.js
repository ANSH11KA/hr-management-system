// Announcements: types and targeting, important flag, publish and expiry
// dates, read / unread per user, history, notifications.
import { afterEach, describe, mock, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import mongoose from "mongoose";

import Announcement from "../src/modules/announcements/models/Announcement.js";
import AnnouncementRead from "../src/modules/announcements/models/AnnouncementRead.js";
import Employee from "../src/modules/employees/models/Employee.js";
import Notification from "../src/modules/notifications/models/Notification.js";
import {
  announcementView,
  assertDates,
  assertTransition,
  assertTypeAudience,
  isLive,
  needsNotification,
  stateOf,
} from "../src/modules/announcements/services/announcementRules.js";
import * as service from "../src/modules/announcements/services/announcementService.js";
import { audienceIncludes, parseAudience } from "../src/shared/utils/audience.js";

const oid = () => new mongoose.Types.ObjectId();
const user = { _id: oid() };
const chain = (value) => {
  const q = {};
  for (const m of ["select", "populate", "sort", "limit", "lean"]) q[m] = () => q;
  q.then = (resolve, reject) => Promise.resolve(value).then(resolve, reject);
  return q;
};
const NOW = new Date("2026-12-07T06:00:00Z");
const hours = (n) => new Date(NOW.getTime() + n * 3600000);

afterEach(() => mock.restoreAll());

describe("targeting", () => {
  const [c1, bu1, loc1] = [oid(), oid(), oid()];
  const employee = { company: c1, businessUnitId: bu1, department: "Sales", locationId: loc1 };

  test("company, business unit, department and location must each match when set", () => {
    assert.equal(audienceIncludes({}, employee), true);
    assert.equal(audienceIncludes({ businessUnits: [bu1] }, employee), true);
    assert.equal(audienceIncludes({ businessUnits: [oid()] }, employee), false);
    assert.equal(audienceIncludes({ companies: [c1], businessUnits: [bu1], departments: ["sales"], locations: [loc1] }, employee), true);
    assert.equal(audienceIncludes({ companies: [c1], locations: [oid()] }, employee), false);
    assert.equal(audienceIncludes({ departments: ["Sales"] }, null), false);
  });

  test("a Department / Business unit / Location announcement must name one", () => {
    assert.throws(() => assertTypeAudience("Department", {}), /at least one department/);
    assert.throws(() => assertTypeAudience("Business unit", { departments: ["Sales"] }), /business unit/);
    assert.throws(() => assertTypeAudience("Location", {}), /location/);
    assert.doesNotThrow(() => assertTypeAudience("Location", { locations: [loc1] }));
    assert.doesNotThrow(() => assertTypeAudience("Company", {}));
    assert.doesNotThrow(() => assertTypeAudience("HR", {}));
  });

  test("audience input: only known lists, valid ids", () => {
    assert.deepEqual(parseAudience(JSON.stringify({ businessUnits: [String(bu1)] })), { companies: [], businessUnits: [String(bu1)], departments: [], locations: [] });
    assert.throws(() => parseAudience({ teams: [] }), /can't have: teams/);
    assert.throws(() => parseAudience({ locations: ["nope"] }), /isn't valid/);
    assert.throws(() => parseAudience({ businessUnits: [] }, { keys: ["companies", "departments", "locations"] }), /can't have: businessUnits/);
  });
});

describe("dates and states", () => {
  test("live between the publish date and the expiry; HR sees Scheduled / Live / Expired", () => {
    const live = { status: "Published", publishAt: hours(-1), expiresAt: hours(5) };
    assert.equal(isLive(live, NOW), true);
    assert.equal(stateOf(live, NOW), "Live");
    assert.equal(stateOf({ status: "Published", publishAt: hours(2) }, NOW), "Scheduled");
    assert.equal(isLive({ status: "Published", publishAt: hours(2) }, NOW), false);
    assert.equal(stateOf({ status: "Published", expiresAt: hours(-1) }, NOW), "Expired");
    assert.equal(stateOf({ status: "Inactive" }, NOW), "Archived");
    assert.equal(isLive({ status: "Draft" }, NOW), false);
  });

  test("expiry after the publish date, and ahead when published", () => {
    assert.throws(() => assertDates({ publishAt: hours(5), expiresAt: hours(4), status: "Draft" }, NOW), /after the publish date/);
    assert.throws(() => assertDates({ expiresAt: hours(-1), status: "Published" }, NOW), /future expiry/);
    assert.doesNotThrow(() => assertDates({ expiresAt: hours(-1), status: "Draft" }, NOW));
  });

  test("Draft -> Published -> Archived; an archived one stays archived", () => {
    assert.equal(assertTransition({ status: "Draft" }, "publish"), "Published");
    assert.throws(() => assertTransition({ status: "Published" }, "publish"), (e) => e.statusCode === 409);
    assert.equal(assertTransition({ status: "Published" }, "archive"), "Archived");
    assert.throws(() => assertTransition({ status: "Inactive" }, "archive"), /already archived/);
  });

  test("older announcements: Inactive shows as Archived, no type counts as HR", () => {
    const view = announcementView({ status: "Inactive", title: "Old", history: [] });
    assert.deepEqual([view.status, view.type, view.important, view.history], ["Archived", "HR", false, undefined]);
  });

  test("a YYYY-MM-DD expiry means the end of that day in IST", () => {
    assert.equal(service.parseWhen("2026-12-31", { label: "Expiry", endOfDay: true }).toISOString(), "2026-12-31T18:29:59.999Z");
    assert.equal(service.parseWhen("2026-12-31", { label: "Publish" }).toISOString(), "2026-12-30T18:30:00.000Z");
    assert.equal(service.parseWhen("", { label: "Publish" }), null);
    assert.throws(() => service.parseWhen("soon", { label: "Publish" }), /isn't a valid date/);
  });
});

describe("service", () => {
  const stubSave = () => mock.method(Announcement.prototype, "save", async function () {
    await this.validate();
    return this;
  });

  test("create, publish (history), edit, archive", async () => {
    stubSave();
    const a = await service.createAnnouncement({ title: "Diwali", description: "Office closed", type: "Company" }, user);
    assert.equal(a.status, "Draft");
    mock.method(Announcement, "findById", async () => a);
    const published = await service.publishAnnouncement(String(a._id), user);
    assert.equal(published.status, "Published");
    const edited = await service.updateAnnouncement(String(a._id), { title: "Diwali holidays" }, user);
    assert.match(edited.history.at(-1).note, /Changed: title/);
    await assert.rejects(service.updateAnnouncement(String(a._id), { status: "Draft" }, user), /can't go back to draft/);
    const archived = await service.archiveAnnouncement(String(a._id), { reason: "Over" }, user);
    assert.equal(archived.status, "Archived");
    assert.deepEqual(archived.history.map((h) => h.action), ["created", "published", "edited", "archived"]);
    await assert.rejects(service.updateAnnouncement(String(a._id), { title: "x" }, user), /archived/);
  });

  test("a Department announcement without a department is refused", async () => {
    stubSave();
    await assert.rejects(service.createAnnouncement({ title: "Sales meet", description: "x", type: "Department" }, user), /at least one department/);
  });

  test("the viewer sees live ones meant for them, important first, with read / unread", async () => {
    const c1 = oid();
    const old = new Date(Date.now() - 2 * 86400000);
    const items = [
      { _id: oid(), title: "Everyone", status: "Published", publishedAt: old },
      { _id: oid(), title: "Important", status: "Published", important: true, publishedAt: old },
      { _id: oid(), title: "Other company", status: "Published", publishedAt: old, audience: { companies: [oid()] } },
      { _id: oid(), title: "Mine", status: "Published", publishedAt: old, audience: { companies: [c1] } },
      { _id: oid(), title: "Later", status: "Published", publishedAt: old, publishAt: new Date(Date.now() + 86400000) },
      { _id: oid(), title: "Expired", status: "Published", publishedAt: old, expiresAt: new Date(Date.now() - 1000) },
    ];
    mock.method(Announcement, "find", () => chain(items));
    mock.method(AnnouncementRead, "find", () => chain([{ announcement: items[0]._id, readAt: new Date() }]));
    const out = await service.listForViewer({ user, employee: { company: c1 } });
    assert.deepEqual(out.announcements.map((a) => a.title), ["Important", "Everyone", "Mine"]);
    assert.deepEqual(out.announcements.map((a) => a.read), [false, true, false]);
    assert.equal(out.unreadCount, 2);
  });

  test("marking read: once per user, only if they can see it", async () => {
    mock.method(Announcement, "findById", () => chain({ _id: oid(), status: "Published", publishedAt: new Date(Date.now() - 1000) }));
    let upsert;
    mock.method(AnnouncementRead, "updateOne", async (filter, update, options) => {
      upsert = { filter, update, options };
      return { upsertedCount: 1 };
    });
    const out = await service.markRead(String(oid()), { user, employee: null });
    assert.equal(out.created, true);
    assert.equal(String(upsert.filter.user), String(user._id));
    assert.ok(upsert.update.$setOnInsert.readAt instanceof Date);
    assert.equal(upsert.options.upsert, true);
    mock.method(Announcement, "findById", () => chain({ _id: oid(), status: "Draft" }));
    await assert.rejects(service.markRead(String(oid()), { user, employee: null }), (e) => e.statusCode === 404);
  });

  test("HR's read report: the audience, unread first", () => {
    const [u1, u2] = [oid(), oid()];
    const rows = service.readRows(
      [
        { _id: oid(), employeeId: "E1", personal: { firstName: "Asha" }, user: { _id: u1 } },
        { _id: oid(), employeeId: "E2", personal: { firstName: "Bala" }, user: { _id: u2 } },
      ],
      [{ user: u1, readAt: new Date("2026-12-05T06:00:00Z") }]
    );
    assert.deepEqual(rows.map((r) => [r.employeeCode, r.read]), [["E2", false], ["E1", true]]);
    const csv = service.readCsv({ rows }).replace(/^﻿/, "").trim().split("\r\n");
    assert.deepEqual(csv, ["Employee ID,Name,Department,Read,Read on", "E2,Bala,,No,", "E1,Asha,,Yes,2026-12-05"]);
  });
});

describe("notifications", () => {
  test("only important ones, once, when live; never to the author", async () => {
    assert.equal(needsNotification({ important: false, status: "Published" }, NOW), false);
    assert.equal(needsNotification({ important: true, status: "Published", publishAt: hours(1) }, NOW), false);
    assert.equal(needsNotification({ important: true, status: "Published", notifiedAt: hours(-1) }, NOW), false);
    assert.equal(needsNotification({ important: true, status: "Published" }, NOW), true);

    const a = { _id: oid(), title: "Fire drill", status: "Published", important: true, audience: {} };
    let claims = 0;
    mock.method(Announcement, "findOneAndUpdate", () => chain(claims++ === 0 ? { ...a, notifiedAt: NOW } : null));
    const [author, reader] = [oid(), oid()];
    mock.method(Employee, "find", () => chain([{ user: { _id: author, isActive: true } }, { user: { _id: reader, isActive: true } }, { user: { _id: oid(), isActive: false } }]));
    const sent = [];
    mock.method(Notification, "insertMany", async (docs) => {
      sent.push(...docs);
      return docs;
    });
    mock.method(Notification, "create", async (doc) => {
      sent.push(...[].concat(doc));
      return doc;
    });
    assert.equal(await service.announceIfDue(a, { actorUserId: author, now: NOW }), 1);
    assert.equal(sent.length, 1);
    assert.equal(String(sent[0].recipient), String(reader));
    assert.equal(sent[0].type, "ANNOUNCEMENT_IMPORTANT");
    assert.equal(await service.announceIfDue(a, { actorUserId: author, now: NOW }), 0);
  });

  test("routes: reading needs announcement.read; managing needs announcement.manage", () => {
    const routes = fs.readFileSync(new URL("../src/routes/index.js", import.meta.url), "utf8");
    for (const r of [
      'r.post("/announcements/:id/read", protect, requirePermission("announcement.read"), announcement.markAnnouncementRead);',
      'r.get("/announcements/:id/reads", protect, manageAnnouncements, announcement.announcementReads);',
      'r.post("/announcements/:id/publish", protect, manageAnnouncements, announcement.publishAnnouncement);',
      'r.patch("/announcements/:id/archive", protect, manageAnnouncements, announcement.archiveAnnouncement);',
    ]) assert.ok(routes.includes(r), r);
  });
});
