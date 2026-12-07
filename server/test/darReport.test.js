// Weekly and monthly DAR reports: ranges, counts, "No data" when nothing
// was due, scope, and the CSV.
import { afterEach, describe, mock, test } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import { buildDarReport, darReportCsv, darReportRange, summarizeDarDays, totalsOf } from "../src/modules/daily-reports/services/darReport.js";
import { loadDayStatuses } from "../src/modules/daily-reports/services/darStatusService.js";
import Employee from "../src/modules/employees/models/Employee.js";
import DailyReport from "../src/modules/daily-reports/models/DailyReport.js";
import LeaveRequest from "../src/modules/leave/models/LeaveRequest.js";
import Company from "../src/modules/organization/models/Company.js";
import Holiday from "../src/modules/attendance/models/Holiday.js";
import Location from "../src/modules/organization/models/Location.js";
import OptionalHolidayChoice from "../src/modules/attendance/models/OptionalHolidayChoice.js";
import { DEFAULT_ROLE_PERMISSIONS } from "../src/modules/users/permissionDefaults.js";

const id = () => new mongoose.Types.ObjectId();

const chain = (value) => {
  const q = {
    populate: () => q,
    select: () => q,
    sort: () => q,
    limit: () => q,
    lean: () => q,
    session: () => q,
    then: (res, rej) => Promise.resolve(value).then(res, rej),
  };
  return q;
};

const day = (date, { expected = true, status = "missing", report = null, deadline = `${date}T23:00:00Z` } = {}) => ({ date, expected, status, report, deadline: new Date(deadline) });

describe("DAR report ranges", () => {
  test("a week runs Monday to Sunday; a month is the calendar month", () => {
    // 2026-12-10 is a Thursday.
    assert.deepEqual(darReportRange({ week: "2026-12-10" }), { period: "week", from: "2026-12-07", to: "2026-12-13" });
    assert.deepEqual(darReportRange({ week: "2026-12-13" }), { period: "week", from: "2026-12-07", to: "2026-12-13" });
    assert.deepEqual(darReportRange({ month: "2026-02" }), { period: "month", from: "2026-02-01", to: "2026-02-28" });
    assert.throws(() => darReportRange({ month: "2026-13" }), /YYYY-MM/);
    assert.throws(() => darReportRange({ from: "2026-01-01", to: "2026-06-30" }), /at most/);
    assert.throws(() => darReportRange({}), /week, a month/);
  });
});

describe("DAR report counts", () => {
  const now = new Date("2026-12-12T00:00:00Z");

  test("due, submitted on time and late, missing, outcomes, hours and the rate", () => {
    const days = [
      day("2026-12-07", { status: "approved", report: { overallStatus: "Approved", isLate: false, totalHours: 8 } }),
      day("2026-12-08", { status: "revision", report: { overallStatus: "Revision Required", isLate: true, totalHours: 6.5 } }),
      day("2026-12-09", { status: "missing" }),
      day("2026-12-10", { expected: false, status: "not_expected" }),
      // Not expected (a holiday), but sent anyway: counted as submitted, not due.
      day("2026-12-11", { expected: false, status: "submitted", report: { overallStatus: "Submitted", isLate: false, totalHours: 2 } }),
      // Deadline still ahead: not due yet.
      day("2026-12-12", { status: "due", deadline: "2026-12-13T05:30:00Z" }),
    ];
    const s = summarizeDarDays(days, now);
    assert.equal(s.due, 3);
    assert.equal(s.submitted, 3);
    assert.equal(s.onTime, 2);
    assert.equal(s.late, 1);
    assert.equal(s.missing, 1);
    assert.equal(s.approved, 1);
    assert.equal(s.revision, 1);
    assert.equal(s.awaitingReview, 1);
    assert.equal(s.hours, 16.5);
    assert.equal(s.averageHours, 5.5);
    assert.equal(s.submissionRate, 66.7);
  });

  test("nothing due: the rate and average are null (No data), not zero", () => {
    const s = summarizeDarDays([day("2026-12-10", { expected: false, status: "not_expected" })], now);
    assert.equal(s.submissionRate, null);
    assert.equal(s.averageHours, null);
    const totals = totalsOf([s]);
    assert.equal(totals.submissionRate, null);
    const csv = darReportCsv({ rows: [{ employee: { employeeId: "E1", name: "Asha", department: "Ops" }, ...s }], totals });
    assert.match(csv, /No data/);
    assert.doesNotMatch(csv, /,0%/);
  });

  test("totals weigh each person's rate by their due days", () => {
    const a = { due: 4, submitted: 4, onTime: 4, late: 0, missing: 0, approved: 4, revision: 0, rejected: 0, awaitingReview: 0, hours: 32, submissionRate: 100 };
    const b = { due: 1, submitted: 0, onTime: 0, late: 0, missing: 1, approved: 0, revision: 0, rejected: 0, awaitingReview: 0, hours: 0, submissionRate: 0 };
    const t = totalsOf([a, b]);
    assert.equal(t.submissionRate, 80);
    assert.equal(t.averageHours, 8);
  });

  test("the CSV has a row per employee and a total row; formulas are neutralised", () => {
    const row = { employee: { employeeId: "E1", name: "=cmd()", department: "Ops" }, due: 2, submitted: 1, onTime: 1, late: 0, missing: 1, approved: 1, revision: 0, rejected: 0, awaitingReview: 0, hours: 7.5, averageHours: 7.5, submissionRate: 50 };
    const csv = darReportCsv({ rows: [row], totals: totalsOf([row]) });
    const lines = csv.trim().split("\r\n");
    assert.equal(lines.length, 3);
    assert.match(lines[0], /DARs due/);
    assert.match(lines[1], /'=cmd\(\)/);
    assert.match(lines[1], /50%$/);
    assert.match(lines[2], /^,Total,/);
  });
});

describe("DAR report with stubbed data", () => {
  afterEach(() => mock.restoreAll());

  test("an employee's report covers only them; days off and full-day leave aren't due", async () => {
    const me = { _id: id(), employeeId: "E1", company: null, joiningDate: new Date("2025-01-01"), employment: {} };
    let employeeFilter;
    mock.method(Employee, "find", (filter) => {
      employeeFilter = filter;
      return chain([me]);
    });
    mock.method(Company, "find", () => chain([]));
    mock.method(Company, "findById", () => chain(null));
    mock.method(Holiday, "find", () => chain([]));
    mock.method(Location, "find", () => chain([]));
    mock.method(OptionalHolidayChoice, "find", () => chain([]));
    mock.method(LeaveRequest, "find", () => chain([{ employee: me._id, startDate: new Date("2026-12-08T00:00:00Z"), endDate: new Date("2026-12-08T00:00:00Z"), dayType: "FullDay" }]));
    mock.method(DailyReport, "find", () =>
      chain([
        { employee: me._id, reportDate: "2026-12-07", overallStatus: "Approved", isLate: false, totalHours: null, tasks: [{ hoursSpent: 3 }, { hoursSpent: 4.5 }] },
      ])
    );

    const report = await buildDarReport({ week: "2026-12-07" }, { permissions: DEFAULT_ROLE_PERMISSIONS.employee, employee: me, now: new Date("2026-12-20T00:00:00Z") });
    assert.deepEqual(employeeFilter._id.$in.map(String), [String(me._id)]);
    const row = report.rows[0];
    // Mon 7 sent, Tue 8 on leave, Wed-Sat missing, Sun 13 weekly off.
    assert.equal(row.due, 5);
    assert.equal(row.submitted, 1);
    assert.equal(row.missing, 4);
    assert.equal(row.hours, 7.5);
    assert.equal(row.submissionRate, 20);
    assert.equal(row.days.find((d) => d.date === "2026-12-08").status, "not_expected");
    assert.equal(row.days.find((d) => d.date === "2026-12-13").status, "not_expected");

    await assert.rejects(
      buildDarReport({ week: "2026-12-07", employee: String(id()) }, { permissions: DEFAULT_ROLE_PERMISSIONS.employee, employee: me }),
      (e) => (e.statusCode ?? e.status) === 403
    );
  });

  test("statuses load in one pass for several employees", async () => {
    mock.method(Company, "find", () => chain([]));
    mock.method(Holiday, "find", () => chain([]));
    mock.method(Location, "find", () => chain([]));
    mock.method(OptionalHolidayChoice, "find", () => chain([]));
    mock.method(LeaveRequest, "find", () => chain([]));
    mock.method(DailyReport, "find", () => chain([]));
    const people = [{ _id: id() }, { _id: id() }];
    const out = await loadDayStatuses(people, { from: "2026-12-07", to: "2026-12-09", now: new Date("2026-12-20") });
    assert.equal(out.size, 2);
    assert.deepEqual(out.get(String(people[0]._id)).map((d) => d.status), ["missing", "missing", "missing"]);
  });
});
