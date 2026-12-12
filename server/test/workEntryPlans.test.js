// Breakdowns as plans (docs/WORK_BREAKDOWN.md, "Plans"): status, times,
// the due-date warning, nesting with and without times, order and moving,
// totals. Pure: no database. The API side is in workEntries.test.js.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import {
  assertChildrenFit,
  checkEntryInput,
  compareEntries,
  dueDateWarning,
  movePlan,
  nextPosition,
  orderEntries,
  overlapping,
  statusOf,
  summarise,
} from "../src/modules/work-breakdown/services/workEntryRules.js";

const id = () => new mongoose.Types.ObjectId();
const TODAY = "2026-12-10";
const ctx = { today: TODAY, nowMinutes: 12 * 60 };
const plan = (extra = {}) => ({ status: "todo", text: "Write the test plan", date: TODAY, ...extra });

describe("rule 1: To do or Done", () => {
  test("status is todo or done; nothing given means done (older clients); anything else is refused", () => {
    assert.equal(checkEntryInput(plan(), ctx).status, "todo");
    assert.equal(checkEntryInput({ text: "x", date: "2026-12-09", startTime: "10:00", endTime: "11:00" }, ctx).status, "done");
    assert.throws(() => checkEntryInput(plan({ status: "doing" }), ctx), /To do or Done/);
  });

  test("records without a status read as done", () => {
    assert.equal(statusOf({}), "done");
    assert.equal(statusOf({ status: "todo" }), "todo");
  });
});

describe("rule 2: a plan's date and times", () => {
  test("a plan may be in the future and needs no times", () => {
    const fields = checkEntryInput(plan({ date: "2027-01-15" }), ctx);
    assert.equal(fields.date, "2027-01-15");
    assert.equal(fields.startTime, null);
    assert.equal(fields.endTime, null);
    assert.equal(fields.minutes, null);
  });

  test("a plan with times keeps them (also later today); one time without the other is refused", () => {
    const fields = checkEntryInput(plan({ startTime: "15:00", endTime: "16:30" }), ctx);
    assert.equal(fields.minutes, 90);
    assert.throws(() => checkEntryInput(plan({ startTime: "15:00" }), ctx), /both the start and end time/);
    assert.throws(() => checkEntryInput(plan({ startTime: "16:00", endTime: "15:00" }), ctx), /after the start/);
  });

  test("a date after the task's due date is saved with a warning", () => {
    assert.match(dueDateWarning({ date: "2026-12-20" }, "2026-12-15"), /after the task's due date \(2026-12-15\)/);
    assert.equal(dueDateWarning({ date: "2026-12-15" }, "2026-12-15"), null);
    assert.equal(dueDateWarning({ date: "2026-12-20" }, null), null);
  });
});

describe("rule 3: a done breakdown", () => {
  test("needs both times", () => {
    assert.throws(() => checkEntryInput({ status: "done", text: "x", date: TODAY }, ctx), /needs its start and end time/);
    assert.throws(() => checkEntryInput({ status: "done", text: "x", date: TODAY, endTime: "11:00" }, ctx), /both the start and end time/);
  });

  test("is not in the future: neither the date nor today's end time", () => {
    assert.throws(() => checkEntryInput({ status: "done", text: "x", date: "2026-12-11", startTime: "09:00", endTime: "10:00" }, ctx), /can't be in the future/);
    assert.throws(() => checkEntryInput({ status: "done", text: "x", date: TODAY, startTime: "11:00", endTime: "12:30" }, ctx), /end time can't be in the future/);
    assert.equal(checkEntryInput({ status: "done", text: "x", date: TODAY, startTime: "11:00", endTime: "12:00" }, ctx).minutes, 60);
  });

  test("a daily report's breakdowns are always done", () => {
    const withDate = { ...ctx, fixedDate: "2026-12-09" };
    assert.equal(checkEntryInput({ text: "x", startTime: "09:00", endTime: "10:00" }, withDate).status, "done");
    assert.throws(() => checkEntryInput({ status: "todo", text: "x" }, withDate), /always done/);
    assert.throws(() => checkEntryInput({ text: "x" }, withDate), /needs its start and end time/);
  });
});

describe("rule 4: under another breakdown", () => {
  const parent = { date: TODAY, startTime: "09:00", endTime: "11:00" };

  test("must fit inside the parent's time when both have times", () => {
    assert.throws(() => checkEntryInput(plan({ startTime: "10:30", endTime: "11:30" }), { ...ctx, parentEntry: parent }), /within the time/);
    assert.throws(() => checkEntryInput(plan({ date: "2026-12-11", startTime: "09:00", endTime: "10:00" }), { ...ctx, parentEntry: parent }), /within the time/);
    assert.equal(checkEntryInput(plan({ startTime: "09:30", endTime: "10:00" }), { ...ctx, parentEntry: parent }).minutes, 30);
  });

  test("no check when either has no times", () => {
    assert.equal(checkEntryInput(plan({ date: "2027-01-01" }), { ...ctx, parentEntry: parent }).date, "2027-01-01");
    const untimedParent = { date: TODAY, startTime: null, endTime: null };
    assert.equal(checkEntryInput(plan({ date: "2027-01-01", startTime: "09:00", endTime: "10:00" }), { ...ctx, parentEntry: untimedParent }).minutes, 60);
  });

  test("giving the parent times later: its timed children must fit; untimed ones don't matter", () => {
    const children = [
      { date: TODAY, startTime: "09:00", endTime: "10:00" },
      { date: "2027-01-01", startTime: null, endTime: null },
    ];
    assert.doesNotThrow(() => assertChildrenFit(children, { date: TODAY, startTime: "08:00", endTime: "11:00" }));
    assert.throws(() => assertChildrenFit(children, { date: TODAY, startTime: "09:30", endTime: "11:00" }), /1 breakdown under it/);
    assert.doesNotThrow(() => assertChildrenFit(children, { date: TODAY, startTime: null, endTime: null }));
  });

  test("overlap warnings only between breakdowns with times", () => {
    const timed = { _id: id(), date: TODAY, startTime: "09:00", endTime: "10:00" };
    const untimed = { _id: id(), date: TODAY, startTime: null, endTime: null };
    assert.equal(overlapping([timed, untimed], { date: TODAY, startTime: "09:30", endTime: "10:30" }).length, 1);
    assert.equal(overlapping([timed], { date: TODAY, startTime: null, endTime: null }).length, 0);
  });
});

describe("rule 5: order and moving", () => {
  const at = (minutesAgo) => new Date(Date.now() - minutesAgo * 60000);
  const a = { _id: id(), depth: 1, date: TODAY, startTime: null, endTime: null, position: 1, createdAt: at(30) };
  const b = { _id: id(), depth: 1, date: TODAY, startTime: null, endTime: null, position: 2, createdAt: at(20) };
  const c = { _id: id(), depth: 1, date: TODAY, startTime: null, endTime: null, position: 3, createdAt: at(10) };
  const early = { _id: id(), depth: 1, date: TODAY, startTime: "08:00", endTime: "09:00", position: 9 };
  const yesterday = { _id: id(), depth: 1, date: "2026-12-09", startTime: null, endTime: null, position: 5 };

  test("by date; on a date, timed by start time, then untimed in manual order", () => {
    assert.deepEqual(orderEntries([c, a, early, b, yesterday]).map((e) => e._id), [yesterday, early, a, b, c].map((e) => e._id));
    assert.ok(compareEntries(early, a) < 0);
  });

  test("moving swaps with the neighbour among untimed siblings on the same date, renumbering the group", () => {
    const changes = movePlan([a, b, c, early, yesterday], c, "up");
    assert.deepEqual(changes.map((x) => [String(x._id), x.position]), [[String(c._id), 2], [String(b._id), 3]]);
  });

  test("first can't go up, last can't go down; a timed one can't be moved", () => {
    assert.throws(() => movePlan([a, b, c], a, "up"), /already first/);
    assert.throws(() => movePlan([a, b, c], c, "down"), /already last/);
    assert.throws(() => movePlan([a, early], early, "up"), /ordered by its time/);
    assert.throws(() => movePlan([a, b], a, "sideways"), /up or down/);
  });

  test("equal positions (older data) are renumbered by when they were added", () => {
    const x = { ...a, position: 0 };
    const y = { ...b, position: 0 };
    assert.deepEqual(movePlan([x, y], y, "up").map((ch) => [String(ch._id), ch.position]), [[String(y._id), 1], [String(x._id), 2]]);
  });

  test("a new breakdown goes last", () => {
    assert.equal(nextPosition([a, b, c]), 4);
    assert.equal(nextPosition([]), 1);
  });
});

describe("rule 6: totals", () => {
  const top = { _id: id(), parentEntry: null, ancestors: [], status: "todo", minutes: 240 };
  const doneInside = { _id: id(), parentEntry: top._id, ancestors: [top._id], status: "done", minutes: 90 };
  const planInside = { _id: id(), parentEntry: top._id, ancestors: [top._id], status: "todo", minutes: 60 };
  const doneTop = { _id: id(), parentEntry: null, ancestors: [], minutes: 60 };
  const plain = { _id: id(), parentEntry: null, ancestors: [], status: "todo", minutes: null };

  test("3 of 5 done style counts; planned time never counts as done", () => {
    const { root } = summarise([top, doneInside, planInside, doneTop, plain]);
    assert.equal(root.allCount, 5);
    assert.equal(root.doneCount, 2);
    // done: the 90 inside a plan counts (different status), plus 60
    assert.equal(root.doneMinutes, 150);
    assert.equal(root.minutes, 150);
    // planned: the 240 plan; the 60 plan inside it splits that time up
    assert.equal(root.plannedMinutes, 240);
  });

  test("under one breakdown: its own time isn't included", () => {
    const { byEntry } = summarise([top, doneInside, planInside]);
    assert.deepEqual(byEntry[String(top._id)], { count: 2, allCount: 2, doneCount: 1, doneMinutes: 90, plannedMinutes: 60, minutes: 90 });
  });
});
