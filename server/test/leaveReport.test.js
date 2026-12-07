// Leave report: days per leave type in a range (working days only, half
// days, clipping), rows and totals per type and department, the range,
// and the CSV. No database access.
import { describe, test } from "node:test";
import assert from "node:assert/strict";

import {
  MAX_REPORT_DAYS,
  leaveDaysByType,
  leaveReportCsv,
  reportRange,
  summarizeLeaveRows,
} from "../src/modules/leave/services/leaveReport.js";
import { makeCalendar } from "../src/modules/attendance/services/workCalendar.js";

// December 2026: Sundays 6, 13, 20, 27; the 8th is a holiday.
const calendar = makeCalendar({ holidays: [{ date: "2026-12-08", name: "Founders' Day" }] });
const ist = (date) => new Date(`${date}T00:00:00+05:30`);
const leave = (leaveType, start, end, extra = {}) => ({
  leaveType,
  startDate: ist(start),
  endDate: ist(end),
  dayType: "FullDay",
  halfDaySession: null,
  ...extra,
});
const half = (leaveType, date, session) => leave(leaveType, date, date, { dayType: "HalfDay", halfDaySession: session });

const types = new Map([
  ["EL", { code: "EL", name: "Earned Leave", paid: true }],
  ["SL", { code: "SL", name: "Sick Leave", paid: true }],
  ["LOP", { code: "LOP", name: "Loss of Pay", paid: false }],
]);

describe("leaveDaysByType", () => {
  test("working days only: the Sunday and the holiday inside a range don't count", () => {
    const days = leaveDaysByType({ leaves: [leave("EL", "2026-12-05", "2026-12-09")], from: "2026-12-01", to: "2026-12-31", calendar });
    // 5, 7, 9 (6 is Sunday, 8 a holiday)
    assert.deepEqual([...days], [["EL", 3]]);
  });

  test("clipped to the range", () => {
    const days = leaveDaysByType({ leaves: [leave("SL", "2026-11-28", "2026-12-02")], from: "2026-12-01", to: "2026-12-31", calendar });
    assert.deepEqual([...days], [["SL", 2]]);
  });

  test("half days are 0.5; both halves of one type make a day; types stay apart", () => {
    const days = leaveDaysByType({
      leaves: [
        half("EL", "2026-12-10", "FirstHalf"),
        half("EL", "2026-12-10", "SecondHalf"),
        half("SL", "2026-12-11", "FirstHalf"),
        half("LOP", "2026-12-11", "SecondHalf"),
      ],
      from: "2026-12-01",
      to: "2026-12-31",
      calendar,
    });
    assert.deepEqual(Object.fromEntries(days), { EL: 1, SL: 0.5, LOP: 0.5 });
  });

  test("older type names map to codes", () => {
    const days = leaveDaysByType({ leaves: [leave("Casual", "2026-12-01", "2026-12-01"), leave("Unpaid", "2026-12-02", "2026-12-02")], from: "2026-12-01", to: "2026-12-31", calendar });
    assert.deepEqual(Object.fromEntries(days), { EL: 1, LOP: 1 });
  });

  test("a leave only on off days counts nothing", () => {
    assert.equal(leaveDaysByType({ leaves: [leave("EL", "2026-12-06", "2026-12-06")], from: "2026-12-01", to: "2026-12-31", calendar }).size, 0);
  });
});

describe("summarizeLeaveRows", () => {
  const entries = [
    { employee: { _id: "1", employeeId: "E1", name: "Asha", department: "Ops" }, days: new Map([["EL", 2], ["LOP", 1]]), pending: 1 },
    { employee: { _id: "2", employeeId: "E2", name: "Ravi", department: "Ops" }, days: new Map([["SL", 0.5]]), pending: 0 },
    { employee: { _id: "3", employeeId: "E3", name: "Meena", department: "" }, days: new Map([["OLD", 1]]), pending: 2 },
  ];
  const report = summarizeLeaveRows(entries, types);

  test("per employee: by type, total, paid and unpaid by the type", () => {
    assert.deepEqual(report.rows[0].byType, { EL: 2, SL: 0, LOP: 1, OLD: 0 });
    assert.equal(report.rows[0].total, 3);
    assert.equal(report.rows[0].paid, 2);
    assert.equal(report.rows[0].unpaid, 1);
    assert.equal(report.rows[0].pending, 1);
  });

  test("a code no longer among the types is kept, as unpaid", () => {
    assert.deepEqual(report.types.at(-1), { code: "OLD", name: "OLD", paid: false });
    assert.equal(report.rows[2].unpaid, 1);
  });

  test("totals per type and overall", () => {
    assert.deepEqual(report.totals, { byType: { EL: 2, SL: 0.5, LOP: 1, OLD: 1 }, total: 4.5, paid: 2.5, unpaid: 2, pending: 3 });
  });

  test("per department, sorted, with a bucket for none", () => {
    assert.deepEqual(
      report.byDepartment.map((item) => [item.department, item.employees, item.total]),
      [
        ["No department", 1, 1],
        ["Ops", 2, 3.5],
      ]
    );
  });
});

describe("reportRange", () => {
  const bad = (query) => assert.throws(() => reportRange(query), (error) => error.statusCode === 400);

  test("a month, or from / to", () => {
    assert.deepEqual(reportRange({ month: "2026-02" }), { from: "2026-02-01", to: "2026-02-28" });
    assert.deepEqual(reportRange({ from: "2026-04-01", to: "2027-03-31" }), { from: "2026-04-01", to: "2027-03-31" });
  });

  test("invalid, reversed or too long", () => {
    bad({ month: "2026-13" });
    bad({ from: "2026-12-10" });
    bad({ from: "2026-12-10", to: "2026-12-09" });
    assert.equal(MAX_REPORT_DAYS, 366);
    bad({ from: "2026-01-01", to: "2027-01-02" });
  });
});

describe("leaveReportCsv", () => {
  test("type columns by name and code, then totals and a total row", () => {
    const report = summarizeLeaveRows(
      [{ employee: { _id: "1", employeeId: "E1", name: "Asha", department: "Ops" }, days: new Map([["EL", 1.5]]), pending: 0 }],
      types
    );
    const lines = leaveReportCsv(report).replace("﻿", "").trim().split("\r\n");
    assert.equal(lines[0], "Employee ID,Name,Department,Earned Leave (EL),Sick Leave (SL),Loss of Pay (LOP),Total,Paid,Unpaid,Pending requests");
    assert.equal(lines[1], "E1,Asha,Ops,1.5,0,0,1.5,1.5,0,0");
    assert.equal(lines[2], ",Total,,1.5,0,0,1.5,1.5,0,0");
  });
});
