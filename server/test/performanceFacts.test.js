// Facts for performance reviewers: computed from records, "No data" (null)
// when nothing backs a number, never zero.
import { afterEach, describe, mock, test } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import { factsFrom, loadPerformanceFacts, orNoData, summarizeAttendance, summarizeTasks } from "../src/modules/performance/services/performanceFacts.js";
import TaskAssignment from "../src/modules/tasks/models/TaskAssignment.js";
import Attendance from "../src/modules/attendance/models/Attendance.js";

const due = (day) => new Date(`${day}T00:00:00Z`);
const at = (day, time = "18:00") => new Date(`${day}T${time}:00+05:30`);

describe("task facts", () => {
  test("on time means completed on or before the due day (IST)", () => {
    const facts = summarizeTasks(
      [
        { status: "Completed", dueDate: due("2026-11-10"), completedAt: at("2026-11-10", "23:30") },
        { status: "Completed", dueDate: due("2026-11-10"), completedAt: at("2026-11-11", "09:00") },
        { status: "In Progress", dueDate: due("2026-11-20") },
        { status: "Pending", dueDate: due("2026-11-30") },
      ],
      { today: "2026-11-25" }
    );
    assert.deepEqual(facts, { due: 4, completed: 2, completedOnTime: 1, completedLate: 1, open: 2, overdue: 1, completionRate: 50, onTimeRate: 25 });
  });

  test("no tasks due: rates are no data, not zero", () => {
    const facts = factsFrom({ tasks: [], attendance: [], darDays: [], today: "2026-11-25" });
    assert.equal(facts.tasks.onTimeRate, null);
    assert.equal(facts.tasks.noData, true);
    assert.equal(orNoData(facts.tasks.onTimeRate, "%"), "No data");
    assert.equal(orNoData(0, "%"), "0%");
  });
});

describe("attendance facts", () => {
  test("late days, early departures and punctuality", () => {
    const facts = summarizeAttendance([
      { status: "Present", isLate: false },
      { status: "Late", isLate: true },
      { status: "Present", isLate: true, earlyDepartureMinutes: 30 },
      { status: "Half Day" },
      { status: "Absent" },
      { status: "Leave" },
    ]);
    assert.deepEqual(facts, { recorded: 6, present: 4, late: 2, earlyDepartures: 1, absent: 1, punctualityRate: 50 });
  });

  test("no attendance records: punctuality is no data", () => {
    const facts = factsFrom({ tasks: [], attendance: [], darDays: [], today: "2026-11-25" });
    assert.equal(facts.attendance.punctualityRate, null);
    assert.equal(facts.attendance.noData, true);
  });
});

describe("DAR facts", () => {
  test("submission rate from the expected days; none due is no data", () => {
    const now = new Date("2026-11-26T12:00:00+05:30");
    const day = (date, report) => ({ date, expected: true, deadline: new Date(`${date}T23:59:00+05:30`), status: report ? "submitted" : "missing", report });
    const facts = factsFrom({
      tasks: [],
      attendance: [],
      darDays: [day("2026-11-23", { overallStatus: "Approved", isLate: false, totalHours: 8 }), day("2026-11-24", null), { date: "2026-11-22", expected: false, status: "not_expected" }],
      today: "2026-11-26",
      now,
    });
    assert.equal(facts.dar.due, 2);
    assert.equal(facts.dar.submissionRate, 50);
    assert.equal(facts.dar.noData, undefined);
    assert.equal(factsFrom({ tasks: [], attendance: [], darDays: [], today: "2026-11-26" }).dar.submissionRate, null);
  });
});

describe("loading", () => {
  afterEach(() => mock.restoreAll());

  test("a period that hasn't started yet reads nothing and is all no data", async () => {
    const find = mock.method(TaskAssignment, "find", () => {
      throw new Error("should not read");
    });
    mock.method(Attendance, "find", () => {
      throw new Error("should not read");
    });
    const facts = await loadPerformanceFacts({ _id: new mongoose.Types.ObjectId() }, { from: "2099-01-01", to: "2099-01-31", now: new Date("2026-12-07T10:00:00Z") });
    assert.equal(find.mock.callCount(), 0);
    assert.equal(facts.tasks.onTimeRate, null);
    assert.equal(facts.dar.submissionRate, null);
  });
});
