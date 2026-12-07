// Attendance day rules: approved leave per date (half days), what a
// working day without a record counts as, off-day check-ins, and the
// missed-punch job. No database access.
import { describe, test } from "node:test";
import assert from "node:assert/strict";

import {
  ATTENDANCE_FLAGS,
  leaveDaysByDate,
  missedPunchFilter,
  missingDayStatus,
  missingDays,
  offDayReason,
  withFlag,
} from "../src/modules/attendance/services/attendanceDays.js";
import { runMissedPunchJob } from "../src/modules/attendance/services/missedPunchJob.js";
import { makeCalendar } from "../src/modules/attendance/services/workCalendar.js";

// December 2026: the 6th and 13th are Sundays.
const calendar = makeCalendar({ holidays: [{ date: "2026-12-08", name: "Founders' Day" }] });

// Leave dates as the leave service stores them: instants whose IST date is
// the leave date (IST midnight = 18:30 UTC the day before).
const ist = (date) => new Date(`${date}T00:00:00+05:30`);
const leave = (start, end, extra = {}) => ({
  _id: `${start}-${end}`,
  leaveType: "Casual",
  startDate: ist(start),
  endDate: ist(end),
  dayType: "FullDay",
  halfDaySession: null,
  ...extra,
});

describe("leaveDaysByDate", () => {
  test("expands a range and clips it to [from, to]", () => {
    const days = leaveDaysByDate([leave("2026-11-30", "2026-12-02")], "2026-12-01", "2026-12-31");
    assert.deepEqual([...days.keys()], ["2026-12-01", "2026-12-02"]);
    assert.equal(days.get("2026-12-01").dayType, "FullDay");
  });

  test("works with UTC-midnight dates too", () => {
    const days = leaveDaysByDate([{ ...leave("2026-12-03", "2026-12-03"), startDate: new Date("2026-12-03T00:00:00Z"), endDate: new Date("2026-12-03T00:00:00Z") }], "2026-12-01", "2026-12-31");
    assert.deepEqual([...days.keys()], ["2026-12-03"]);
  });

  test("a half day stays half; both halves make a full day; full wins", () => {
    const first = leave("2026-12-04", "2026-12-04", { dayType: "HalfDay", halfDaySession: "FirstHalf" });
    const second = leave("2026-12-04", "2026-12-04", { dayType: "HalfDay", halfDaySession: "SecondHalf" });
    const full = leave("2026-12-04", "2026-12-04");
    const range = ["2026-12-01", "2026-12-31"];

    const half = leaveDaysByDate([first], ...range).get("2026-12-04");
    assert.equal(half.dayType, "HalfDay");
    assert.equal(half.halfDaySession, "FirstHalf");

    assert.equal(leaveDaysByDate([first, second], ...range).get("2026-12-04").dayType, "FullDay");
    assert.equal(leaveDaysByDate([first, first], ...range).get("2026-12-04").dayType, "HalfDay");
    assert.equal(leaveDaysByDate([first, full], ...range).get("2026-12-04").dayType, "FullDay");
    assert.equal(leaveDaysByDate([full, first], ...range).get("2026-12-04").dayType, "FullDay");
  });
});

describe("days without a record", () => {
  test("full-day leave is Leave; half-day leave or none is Absent", () => {
    assert.equal(missingDayStatus({ dayType: "FullDay" }), "Leave");
    assert.equal(missingDayStatus({ dayType: "HalfDay" }), "Absent");
    assert.equal(missingDayStatus(null), "Absent");
  });

  test("missingDays lists past working days only, with leave attached", () => {
    const leaveByDate = leaveDaysByDate(
      [
        leave("2026-12-02", "2026-12-02"),
        leave("2026-12-03", "2026-12-03", { dayType: "HalfDay", halfDaySession: "SecondHalf" }),
      ],
      "2026-12-01",
      "2026-12-31"
    );
    const days = missingDays({
      month: "2026-12",
      today: "2026-12-10",
      joiningDate: "2026-12-02",
      recordedDates: new Set(["2026-12-04", "2026-12-05"]),
      calendar,
      leaveByDate,
    });
    // 1st: before joining. 4th, 5th: recorded. 6th: Sunday. 8th: holiday.
    // 10th: today.
    assert.deepEqual(
      days.map((day) => [day.date, day.status]),
      [
        ["2026-12-09", "Absent"],
        ["2026-12-07", "Absent"],
        ["2026-12-03", "Absent"],
        ["2026-12-02", "Leave"],
      ]
    );
    const halfDay = days.find((day) => day.date === "2026-12-03");
    assert.equal(halfDay.synthetic, true);
    assert.equal(halfDay.leave.dayType, "HalfDay");
    assert.equal(halfDay.leave.halfDaySession, "SecondHalf");
    assert.equal(days.find((day) => day.date === "2026-12-09").leave, null);
  });

  test("no joining date means every past working day counts", () => {
    const days = missingDays({
      month: "2026-12",
      today: "2026-12-03",
      joiningDate: null,
      recordedDates: new Set(),
      calendar,
      leaveByDate: new Map(),
    });
    assert.deepEqual(days.map((day) => day.date), ["2026-12-02", "2026-12-01"]);
  });
});

describe("offDayReason", () => {
  test("weekly off, holiday and approved full-day leave are off days", () => {
    assert.equal(offDayReason(calendar, "2026-12-06"), "weekly_off");
    assert.equal(offDayReason(calendar, "2026-12-08"), "holiday");
    assert.equal(offDayReason(calendar, "2026-12-07", { dayType: "FullDay" }), "leave");
  });

  test("a normal day, or half-day leave, is not", () => {
    assert.equal(offDayReason(calendar, "2026-12-07"), null);
    assert.equal(offDayReason(calendar, "2026-12-07", { dayType: "HalfDay" }), null);
  });
});

describe("missed punch", () => {
  test("filter: checked in, no check-out, not yet flagged, day over", () => {
    const filter = missedPunchFilter("2026-12-10");
    assert.deepEqual(filter.checkInAt, { $ne: null });
    assert.equal(filter.checkOutAt, null);
    assert.deepEqual(filter.flags, { $ne: "missed_punch" });
    // Day shifts: anything before today. Night shifts: one more day.
    assert.deepEqual(filter.$or, [
      { date: { $lt: "2026-12-09" } },
      { date: "2026-12-09", "shiftSnapshot.isNightShift": { $ne: true } },
    ]);
    assert.equal(filter.$and, undefined);
    assert.deepEqual(missedPunchFilter("2026-12-10", { since: "2026-12-01" }).$and, [{ date: { $gte: "2026-12-01" } }]);
  });

  // A fake model that applies the filter to records in memory.
  const matches = (record, filter, today) => {
    if (!record.checkInAt || record.checkOutAt) return false;
    if ((record.flags || []).includes("missed_punch")) return false;
    const yesterday = filter.$or[1].date;
    const dayOver = record.date < yesterday || (record.date === yesterday && !record.shiftSnapshot?.isNightShift);
    return dayOver && record.date < today;
  };
  const fakeModel = (records, today) => ({
    updateMany: async (filter, update) => {
      assert.deepEqual(update, { $addToSet: { flags: "missed_punch" } });
      let modifiedCount = 0;
      for (const record of records) {
        if (matches(record, filter, today)) {
          record.flags = [...(record.flags || []), "missed_punch"];
          modifiedCount += 1;
        }
      }
      return { modifiedCount };
    },
    countDocuments: async (filter) => records.filter((record) => matches(record, filter, today)).length,
  });

  test("the job flags forgotten check-outs once, and leaves today and night shifts alone", async () => {
    const today = "2026-12-10";
    const at = new Date("2026-12-09T04:00:00Z");
    const records = [
      { id: "forgot-yesterday", date: "2026-12-09", checkInAt: at, checkOutAt: null },
      { id: "forgot-last-week", date: "2026-12-03", checkInAt: at, checkOutAt: null },
      { id: "checked-out", date: "2026-12-09", checkInAt: at, checkOutAt: at },
      { id: "today", date: "2026-12-10", checkInAt: at, checkOutAt: null },
      { id: "night-yesterday", date: "2026-12-09", checkInAt: at, checkOutAt: null, shiftSnapshot: { isNightShift: true } },
      { id: "night-older", date: "2026-12-08", checkInAt: at, checkOutAt: null, shiftSnapshot: { isNightShift: true } },
    ];
    const model = fakeModel(records, today);

    const dry = await runMissedPunchJob({ today, dryRun: true, model });
    assert.equal(dry.matching, 3);
    assert.ok(records.every((record) => !record.flags));

    assert.equal((await runMissedPunchJob({ today, model })).flagged, 3);
    assert.deepEqual(
      records.filter((record) => record.flags?.includes("missed_punch")).map((record) => record.id),
      ["forgot-yesterday", "forgot-last-week", "night-older"]
    );
    assert.equal((await runMissedPunchJob({ today, model })).flagged, 0);
  });
});

describe("withFlag", () => {
  test("adds once, removes, keeps the others", () => {
    assert.deepEqual(withFlag(["missed_punch"], "left_early", true), ["missed_punch", "left_early"]);
    assert.deepEqual(withFlag(["left_early", "left_early"], "left_early", true), ["left_early"]);
    assert.deepEqual(withFlag(["left_early", "missed_punch"], "left_early", false), ["missed_punch"]);
    assert.deepEqual(withFlag(undefined, "left_early", false), []);
    assert.ok(ATTENDANCE_FLAGS.includes("left_early"));
  });
});
