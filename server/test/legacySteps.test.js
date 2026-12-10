// Old one-level task steps -> work breakdown entries
// (work-breakdown/services/legacySteps.js, used by
// scripts/migrateTaskStepsToWorkEntries.js). Pure: no database.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import { remarkOf, stepToEntry } from "../src/modules/work-breakdown/services/legacySteps.js";
import { LIMITS } from "../src/modules/work-breakdown/services/workEntryRules.js";

const id = () => new mongoose.Types.ObjectId();
const task = { _id: id(), assignedTo: id(), createdAt: new Date("2026-12-01T05:00:00Z") };
const user = id();
const step = {
  _id: id(),
  title: "Collect the data",
  description: "From the three branches",
  date: "2026-12-02",
  startTime: "10:00",
  endTime: "11:30",
  status: "Completed",
  blocker: { hasBlocker: true, description: "Branch C late", status: "Resolved", resolutionNote: "Called them" },
  employeeRemark: "Done early",
  managerRemark: "Good",
  managerRemarkAt: new Date("2026-12-03T06:00:00Z"),
};

describe("old task steps become entries", () => {
  test("a step becomes one top-level entry under its task, keeping everything", () => {
    const { entry, skip } = stepToEntry(task, step, 0, { ownerUserId: user });
    assert.equal(skip, undefined);
    assert.equal(entry.parentType, "task");
    assert.equal(entry.task, task._id);
    assert.equal(entry.owner, task.assignedTo);
    assert.equal(entry.depth, 1);
    assert.equal(entry.text, "Collect the data");
    assert.equal(entry.date, "2026-12-02");
    assert.equal(entry.minutes, 90);
    assert.equal(entry.createdBy, user);
    assert.equal(entry.createdByEmployee, task.assignedTo);
    assert.equal(entry.managerRemark, "Good");
    assert.deepEqual(entry.managerRemarkAt, step.managerRemarkAt);
    assert.equal(entry.legacyStep.step, step._id);
    assert.deepEqual(entry.legacyStep.data, step);
  });

  test("the remark carries the description, status, blocker and old remark", () => {
    assert.equal(
      remarkOf(step),
      "From the three branches\nStatus: Completed\nBlocker: Branch C late (Resolved) resolved: Called them\nEmployee remark: Done early"
    );
    const long = remarkOf({ description: "x".repeat(LIMITS.remark + 50) });
    assert.equal(long.length, LIMITS.remark);
  });

  test("steps that can't become entries are skipped with a reason", () => {
    assert.match(stepToEntry(task, { ...step, endTime: "09:00" }, 0, { ownerUserId: user }).skip, /end time/);
    assert.match(stepToEntry(task, { ...step, date: "" }, 0, { ownerUserId: user }).skip, /date/);
    assert.match(stepToEntry(task, { ...step, startTime: "9:00" }, 0, { ownerUserId: user }).skip, /start and end/);
    assert.match(stepToEntry(task, step, 0, { ownerUserId: null }).skip, /user account/);
  });

  test("an untitled step gets a name; no manager remark means no remark time", () => {
    const { entry } = stepToEntry(task, { ...step, title: "", managerRemark: "" }, 2, { ownerUserId: user });
    assert.equal(entry.text, "Step 3");
    assert.equal(entry.managerRemarkAt, null);
  });
});
