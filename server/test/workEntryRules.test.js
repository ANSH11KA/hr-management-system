// Work breakdown rules (work-breakdown/services/workEntryRules.js): input
// checks, nesting and limits, locks, who may read / add / change / remark,
// deleting a branch, totals. Pure: no database.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import {
  LIMITS,
  REMARK,
  WRITE,
  accessTo,
  assertCanAdd,
  assertCanChange,
  assertCanRead,
  assertCanRemark,
  checkEntryInput,
  checkRemark,
  checkRoom,
  deletePlan,
  formatMinutes,
  isLocked,
  minutesBetween,
  overlapping,
  placeUnder,
  summarise,
} from "../src/modules/work-breakdown/services/workEntryRules.js";

const id = () => new mongoose.Types.ObjectId();
const status = (code) => (error) => error.status === code;

const TODAY = "2026-12-10";
const NOON = 12 * 60;
const ctx = { today: TODAY, nowMinutes: NOON };
const good = { text: "Drafted the client email", date: "2026-12-09", startTime: "10:00", endTime: "11:30" };

describe("entry input", () => {
  test("a valid entry gets its duration; no help means no helpers", () => {
    const entry = checkEntryInput({ ...good, text: "  Drafted the client email  ", helpers: [String(id())] }, ctx);
    assert.equal(entry.text, "Drafted the client email");
    assert.equal(entry.minutes, 90);
    assert.equal(entry.helped, false);
    assert.deepEqual(entry.helpers, []);
    assert.equal(entry.helpRequest, null);
  });

  test("the text is required and limited", () => {
    assert.throws(() => checkEntryInput({ ...good, text: "  " }, ctx), /Say which part of the task you did/);
    assert.throws(() => checkEntryInput({ ...good, text: "x".repeat(LIMITS.text + 1) }, ctx), status(400));
  });

  test("times: HH:mm, end after start on the same day", () => {
    assert.throws(() => checkEntryInput({ ...good, startTime: "9:00" }, ctx), /HH:mm/);
    assert.throws(() => checkEntryInput({ ...good, endTime: "10:00" }, ctx), /after the start/);
    assert.throws(() => checkEntryInput({ ...good, startTime: "23:00", endTime: "01:00" }, ctx), /same day/);
  });

  test("dates: real, not in the future; today's end not after now", () => {
    assert.throws(() => checkEntryInput({ ...good, date: "2026-02-30" }, ctx), /real date/);
    assert.throws(() => checkEntryInput({ ...good, date: "2026-12-11" }, ctx), /future/);
    assert.throws(() => checkEntryInput({ ...good, date: TODAY, startTime: "11:00", endTime: "12:30" }, ctx), /end time can't be in the future/);
    assert.equal(checkEntryInput({ ...good, date: TODAY, startTime: "11:00", endTime: "12:00" }, ctx).minutes, 60);
  });

  test("an entry under a daily report is on the report's date", () => {
    assert.equal(checkEntryInput({ ...good, date: undefined }, { ...ctx, fixedDate: "2026-12-08" }).date, "2026-12-08");
    assert.throws(() => checkEntryInput(good, { ...ctx, fixedDate: "2026-12-08" }), /report's date/);
  });

  test("a sub-entry stays within the entry above it", () => {
    const parentEntry = { date: "2026-12-09", startTime: "10:00", endTime: "11:30" };
    assert.equal(checkEntryInput({ ...good, startTime: "10:15", endTime: "11:00" }, { ...ctx, parentEntry }).minutes, 45);
    assert.throws(() => checkEntryInput({ ...good, startTime: "09:45", endTime: "11:00" }, { ...ctx, parentEntry }), /within the time/);
    assert.throws(() => checkEntryInput({ ...good, date: "2026-12-08" }, { ...ctx, parentEntry }), /within the time/);
  });

  test("helped: yes needs at least one helper, at most the limit, no duplicates", () => {
    const a = String(id());
    const entry = checkEntryInput({ ...good, helped: true, helpers: [a, a] }, ctx);
    assert.deepEqual(entry.helpers, [a]);
    assert.throws(() => checkEntryInput({ ...good, helped: true, helpers: [] }, ctx), /Pick who helped/);
    assert.throws(() => checkEntryInput({ ...good, helped: "yes" }, ctx), /yes or no/);
    const many = Array.from({ length: LIMITS.helpers + 1 }, () => String(id()));
    assert.throws(() => checkEntryInput({ ...good, helped: true, helpers: many }, ctx), /At most/);
    assert.throws(() => checkEntryInput({ ...good, helped: true, helpers: ["x"] }, { ...ctx, isObjectId: mongoose.Types.ObjectId.isValid }), /Invalid helper/);
  });

  test("remarks are limited", () => {
    assert.throws(() => checkEntryInput({ ...good, employeeRemark: "x".repeat(LIMITS.remark + 1) }, ctx), status(400));
    assert.equal(checkRemark("  Good work  "), "Good work");
    assert.throws(() => checkRemark(5), status(400));
    assert.throws(() => checkRemark("x".repeat(LIMITS.remark + 1)), status(400));
  });
});

describe("nesting and limits", () => {
  test("depth grows by one and stops at the limit", () => {
    assert.deepEqual(placeUnder(null), { depth: 1, ancestors: [] });
    const top = { _id: id(), depth: 1, ancestors: [] };
    const second = placeUnder(top);
    assert.deepEqual(second, { depth: 2, ancestors: [top._id] });
    assert.throws(() => placeUnder({ _id: id(), depth: LIMITS.maxDepth, ancestors: [] }), /levels deep/);
  });

  test("entries per row and per breakdown are limited", () => {
    assert.doesNotThrow(() => checkRoom({ siblings: LIMITS.maxChildren - 1, total: 10 }));
    assert.throws(() => checkRoom({ siblings: LIMITS.maxChildren, total: 10 }), /under one row/);
    assert.throws(() => checkRoom({ siblings: 1, total: LIMITS.maxPerParent }), /for one task or report line/);
  });

  test("overlapping siblings are found (for a warning)", () => {
    const a = { _id: id(), date: "2026-12-09", startTime: "10:00", endTime: "11:00" };
    const b = { _id: id(), date: "2026-12-09", startTime: "11:00", endTime: "12:00" };
    assert.deepEqual(overlapping([a, b], { date: "2026-12-09", startTime: "10:30", endTime: "10:45" }), [a]);
    assert.deepEqual(overlapping([a, b], { date: "2026-12-09", startTime: "12:00", endTime: "12:30" }), []);
    assert.deepEqual(overlapping([a], { ...a }), [], "an entry doesn't overlap itself");
  });
});

describe("locks and access", () => {
  test("locked: a completed task; a report once submitted", () => {
    assert.equal(isLocked({ parentType: "task", task: { status: "In Progress" } }), false);
    assert.equal(isLocked({ parentType: "task", task: { status: "Completed" } }), true);
    for (const overallStatus of ["Draft", "Revision Required"]) assert.equal(isLocked({ parentType: "dar_line", report: { overallStatus } }), false);
    for (const overallStatus of ["Submitted", "Approved", "Rejected", "Under Review"]) assert.equal(isLocked({ parentType: "dar_line", report: { overallStatus } }), true);
  });

  test("D4: a report's entries follow its editable state, also back after a revision request", () => {
    const owner = id();
    const access = accessTo({ permissions: ["dar.own.read", WRITE], employee: { _id: owner }, parentType: "dar_line", owner, scopeIds: [owner] });
    const entry = { createdByEmployee: owner };
    const me = { employee: { _id: owner } };
    // Draft -> Submitted -> Revision Required (manager) -> Submitted -> Approved
    const states = [
      ["Draft", true],
      ["Submitted", false],
      ["Revision Required", true],
      ["Submitted", false],
      ["Approved", false],
    ];
    for (const [overallStatus, editable] of states) {
      const locked = isLocked({ parentType: "dar_line", report: { overallStatus } });
      assert.equal(!locked, editable, overallStatus);
      if (editable) {
        assert.doesNotThrow(() => assertCanAdd(access, locked), overallStatus);
        assert.doesNotThrow(() => assertCanChange(access, locked, entry, me), overallStatus);
      } else {
        assert.throws(() => assertCanChange(access, locked, entry, me), /read-only/, overallStatus);
      }
    }
  });

  const owner = id();
  const helper = id();
  const manager = id();
  const colleague = id();
  const task = { helpers: [{ employee: helper }] };
  const EMPLOYEE = ["task_assignment.read", WRITE];
  const MANAGER = ["task_assignment.team.read", WRITE, REMARK];
  const HR = ["task_assignment.org.read", WRITE, REMARK];

  const access = (employee, permissions, scopeIds, reviewIds = scopeIds) =>
    accessTo({ permissions, employee: employee && { _id: employee }, parentType: "task", owner, task, scopeIds, reviewIds });

  test("the owner reads and adds, but doesn't remark on their own work", () => {
    const a = access(owner, EMPLOYEE, [owner]);
    assert.deepEqual(a, { canRead: true, canAdd: true, canRemark: false });
  });

  test("a helper on the task reads and adds its own entries", () => {
    assert.deepEqual(access(helper, EMPLOYEE, [helper]), { canRead: true, canAdd: true, canRemark: false });
  });

  test("another employee can't read or change the entries (404)", () => {
    const a = access(colleague, EMPLOYEE, [colleague]);
    assert.deepEqual(a, { canRead: false, canAdd: false, canRemark: false });
    assert.throws(() => assertCanRead(a), status(404));
    assert.throws(() => assertCanAdd(a, false), status(404));
    assert.throws(() => assertCanChange(a, false, { createdByEmployee: colleague }, { employee: { _id: colleague } }), status(404));
  });

  test("the manager reads and remarks but doesn't add to a report's work; outside the team, 404", () => {
    const a = access(manager, MANAGER, [manager, owner]);
    assert.deepEqual(a, { canRead: true, canAdd: false, canRemark: true });
    assert.throws(() => assertCanAdd(a, false), status(403));
    assert.equal(access(manager, MANAGER, [manager]).canRead, false);
  });

  test("HR reads everything and remarks, also without an employee profile", () => {
    assert.deepEqual(access(null, HR, null), { canRead: true, canAdd: false, canRemark: true });
  });

  test("without the write permission nobody adds, even the owner", () => {
    assert.equal(access(owner, ["task_assignment.read"], [owner]).canAdd, false);
  });

  test("locked: no adding or changing; the manager remark still allowed", () => {
    const own = access(owner, EMPLOYEE, [owner]);
    assert.throws(() => assertCanAdd(own, true), /read-only/);
    const entry = { createdByEmployee: owner };
    assert.throws(() => assertCanChange(own, true, entry, { employee: { _id: owner } }), /read-only/);
    assert.doesNotThrow(() => assertCanRemark(access(manager, MANAGER, [manager, owner]), entry, { employee: { _id: manager } }));
  });

  test("only one's own entries can be changed", () => {
    const user = { _id: id() };
    const own = access(owner, EMPLOYEE, [owner]);
    assert.doesNotThrow(() => assertCanChange(own, false, { createdBy: user._id }, { user, employee: { _id: owner } }));
    assert.throws(() => assertCanChange(own, false, { createdBy: id(), createdByEmployee: helper }, { user, employee: { _id: owner } }), /only breakdowns you added/);
  });

  test("no manager remark on one's own entry or without the permission", () => {
    const helperAccess = access(helper, [...EMPLOYEE, REMARK], [helper, owner]);
    assert.throws(() => assertCanRemark(helperAccess, { createdByEmployee: helper }, { employee: { _id: helper } }), /your own breakdown/);
    assert.throws(() => assertCanRemark(access(colleague, EMPLOYEE, [colleague, owner]), { createdByEmployee: owner }, { employee: { _id: colleague } }), status(403));
  });
});

describe("delete and totals", () => {
  const top = { _id: id(), parentEntry: null, ancestors: [], minutes: 90 };
  const child = { _id: id(), parentEntry: top._id, ancestors: [top._id], minutes: 30 };
  const grandchild = { _id: id(), parentEntry: child._id, ancestors: [top._id, child._id], minutes: 10 };
  const other = { _id: id(), parentEntry: null, ancestors: [], minutes: 45 };
  const all = [top, child, grandchild, other];

  test("an entry with sub-entries is deleted only with them", () => {
    assert.throws(() => deletePlan(top, all), (e) => e.status === 409 && /2 breakdowns under it/.test(e.message));
    assert.deepEqual(deletePlan(top, all, { withChildren: true }).map(String), [top, child, grandchild].map((e) => String(e._id)));
    assert.deepEqual(deletePlan(other, all).map(String), [String(other._id)]);
  });

  test("totals: direct entries' time, counts at every level", () => {
    const { root, byEntry } = summarise(all);
    const t = (count, allCount, minutes) => ({ count, allCount, doneCount: allCount, doneMinutes: minutes, plannedMinutes: 0, minutes });
    assert.deepEqual(root, t(2, 4, 135));
    assert.deepEqual(byEntry[String(top._id)], t(1, 2, 30));
    assert.deepEqual(byEntry[String(child._id)], t(1, 1, 10));
    assert.deepEqual(byEntry[String(other._id)], t(0, 0, 0));
  });

  test("durations read as hours and minutes", () => {
    assert.equal(formatMinutes(90), "1h 30m");
    assert.equal(formatMinutes(120), "2h");
    assert.equal(formatMinutes(45), "45m");
    assert.equal(minutesBetween("09:15", "10:00"), 45);
  });
});
