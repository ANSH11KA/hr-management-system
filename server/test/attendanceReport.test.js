// Monthly attendance report: one employee's month as day codes and totals,
// and the sum of rows. No database access.
import { describe, test } from "node:test";
import assert from "node:assert/strict";

import { TOTAL_COLUMNS, monthlyReportCsv, summarizeEmployeeMonth, sumTotals } from "../src/modules/attendance/services/attendanceReport.js";
import { leaveDaysByDate } from "../src/modules/attendance/services/attendanceDays.js";
import { makeCalendar } from "../src/modules/attendance/services/workCalendar.js";

// December 2026: Sundays are the 6th, 13th, 20th, 27th; the 8th is a holiday.
const calendar = makeCalendar({ holidays: [{ date: "2026-12-08", name: "Founders' Day" }] });
const ist = (date) => new Date(`${date}T00:00:00+05:30`);
const leave = (start, end, extra = {}) => ({ startDate: ist(start), endDate: ist(end), dayType: "FullDay", halfDaySession: null, ...extra });
const record = (date, status = "Present", extra = {}) => ({
  date,
  status,
  checkInAt: new Date(`${date}T09:30:00+05:30`),
  workingMinutes: status === "Present" ? 480 : status === "Half Day" ? 300 : 60,
  isLate: false,
  flags: [],
  ...extra,
});

const month = (input) =>
  summarizeEmployeeMonth({ month: "2026-12", today: "2026-12-10", calendar, ...input });

describe("summarizeEmployeeMonth", () => {
  test("codes each day up to today; later days are blank", () => {
    const { days, totals } = month({
      records: [
        record("2026-12-01"),
        record("2026-12-02", "Half Day"),
        record("2026-12-03", "Absent"),
        record("2026-12-04", "Present", { isLate: true, flags: ["left_early"] }),
        record("2026-12-05", "Present", { flags: ["missed_punch"] }),
        record("2026-12-06"), // Sunday, worked
      ],
      leaveByDate: leaveDaysByDate(
        [leave("2026-12-07", "2026-12-07"), leave("2026-12-09", "2026-12-09", { dayType: "HalfDay", halfDaySession: "FirstHalf" })],
        "2026-12-01",
        "2026-12-31"
      ),
    });
    assert.deepEqual(
      ["01", "02", "03", "04", "05", "06", "07", "08", "09", "10", "11", "31"].map((day) => days[`2026-12-${day}`]),
      ["P", "HD", "A", "P", "P", "WO*", "L", "H", "HL", "", "", ""]
    );
    assert.deepEqual(totals, {
      workingDays: 7, // 1-5, 7 and 9 = present + half day + absent + leave
      present: 3,
      halfDay: 1,
      absent: 2, // the 3rd (record) and the 9th (half-day leave, no record)
      leave: 1,
      halfDayLeave: 1,
      weeklyOffs: 1,
      holidays: 1,
      workedOnOffDay: 1,
      late: 1,
      earlyDeparture: 1,
      missedPunch: 1,
      workedHours: 8 + 5 + 1 + 8 + 8 + 8, // the 1st to 6th
    });
  });

  test("working days count only the days already judged", () => {
    // 1-5, 7 and 9: the 6th is a Sunday, the 8th a holiday, today (10th) has no record.
    const { totals } = month({});
    assert.equal(totals.workingDays, 7);
    assert.equal(totals.absent, 7);
  });

  test("today counts once it has a record", () => {
    const { days, totals } = month({ records: [record("2026-12-10")] });
    assert.equal(days["2026-12-10"], "P");
    assert.equal(totals.present, 1);
  });

  test("days before joining and from the exit date are blank", () => {
    const { days, totals } = month({ joiningDate: "2026-12-03", exitDate: "2026-12-05" });
    assert.equal(days["2026-12-02"], "");
    assert.equal(days["2026-12-03"], "A");
    assert.equal(days["2026-12-04"], "A");
    assert.equal(days["2026-12-05"], "");
    assert.equal(totals.workingDays, 2);
  });

  test("a whole past month", () => {
    const { days, totals } = summarizeEmployeeMonth({ month: "2026-11", today: "2026-12-10", calendar });
    assert.equal(Object.keys(days).length, 30);
    // November 2026 has 5 Sundays (1, 8, 15, 22, 29).
    assert.equal(totals.weeklyOffs, 5);
    assert.equal(totals.workingDays, 25);
  });

  test("an off day without a record is just the off day", () => {
    const { days, totals } = month({});
    assert.equal(days["2026-12-06"], "WO");
    assert.equal(days["2026-12-08"], "H");
    assert.equal(totals.workedOnOffDay, 0);
  });
});

describe("sumTotals", () => {
  test("adds every column", () => {
    const a = month({ records: [record("2026-12-01")] });
    const b = month({ records: [record("2026-12-01", "Half Day")] });
    const totals = sumTotals([a, b]);
    assert.deepEqual(Object.keys(totals), TOTAL_COLUMNS.map(([key]) => key));
    assert.equal(totals.present, 1);
    assert.equal(totals.halfDay, 1);
    assert.equal(totals.workingDays, 14);
    assert.equal(totals.workedHours, 13);
  });
});

describe("monthlyReportCsv", () => {
  test("employee, a column per day, totals, then a total row", () => {
    const a = month({ records: [record("2026-12-01")] });
    const report = {
      month: "2026-12",
      dates: ["2026-12-01", "2026-12-02"],
      rows: [{ employee: { employeeId: "E1", name: "Asha, R", department: "Ops", designation: "" }, ...a }],
      totals: sumTotals([a]),
    };
    const lines = monthlyReportCsv(report).replace("﻿", "").trim().split("\r\n");
    assert.equal(lines.length, 3);
    const header = lines[0].split(",");
    assert.deepEqual(header.slice(0, 6), ["Employee ID", "Name", "Department", "Designation", "01", "02"]);
    assert.equal(header.at(-1), "Worked hours");
    assert.ok(lines[1].startsWith('E1,"Asha, R",Ops,,P,A,'));
    assert.ok(lines[2].startsWith(",Total,,,,,"));
  });
});
