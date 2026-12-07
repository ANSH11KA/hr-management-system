// Daily Activity Reports, part 1: deadline and late flag, hours, drafts,
// editing after the day, expected days, scope and no self-review
// (darRules and the controller with stubbed models).
import { afterEach, describe, mock, test } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import {
  assertCanEdit,
  computeHours,
  darDeadline,
  dayStatus,
  isDarExpected,
  lateness,
  leaveDayMap,
  reportTexts,
  submissionFields,
} from "../src/modules/daily-reports/services/darRules.js";
import { makeCalendar } from "../src/modules/attendance/services/workCalendar.js";
import { createReport, listReports, reviewTask, updateReport } from "../src/modules/reports/controllers/report.js";
import DailyReport from "../src/modules/daily-reports/models/DailyReport.js";
import Company from "../src/modules/organization/models/Company.js";
import Employee from "../src/modules/employees/models/Employee.js";
import { DEFAULT_ROLE_PERMISSIONS } from "../src/modules/users/permissionDefaults.js";
import { todayStr } from "../src/shared/utils/time.js";
import { addDays } from "../src/shared/utils/rules.js";

const id = () => new mongoose.Types.ObjectId();

const chain = (value) => {
  const q = {
    populate: () => q,
    select: () => q,
    sort: () => q,
    limit: () => q,
    lean: () => q,
    distinct: async () => value,
    then: (res, rej) => Promise.resolve(value).then(res, rej),
  };
  return q;
};

const run = (handler, req) =>
  new Promise((resolve) => {
    const res = {
      statusCode: 200,
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(body) {
        resolve({ status: this.statusCode, body });
        return this;
      },
    };
    handler(req, res, (error) => resolve({ status: error.statusCode || error.status || 500, body: { message: error.message } }));
  });

describe("DAR rules", () => {
  test("the deadline is 11:00 IST the next day unless the company changes it", () => {
    assert.equal(darDeadline("2026-12-07").toISOString(), "2026-12-08T05:30:00.000Z");
    assert.equal(darDeadline("2026-12-31", "18:30").toISOString(), "2027-01-01T13:00:00.000Z");
    assert.equal(darDeadline("2026-12-07", "bad").toISOString(), "2026-12-08T05:30:00.000Z");
  });

  test("late: after the deadline, by whole minutes; the first submission decides", () => {
    const deadline = darDeadline("2026-12-07");
    assert.deepEqual(lateness(new Date("2026-12-08T05:29:00Z"), deadline), { isLate: false, lateMinutes: 0 });
    assert.deepEqual(lateness(new Date("2026-12-08T06:00:30Z"), deadline), { isLate: true, lateMinutes: 31 });
    const first = submissionFields({ report: { reportDate: "2026-12-07" }, now: new Date("2026-12-08T07:00:00Z") });
    assert.equal(first.isLate, true);
    assert.equal(first.lateMinutes, 90);
    const again = submissionFields({ report: { reportDate: "2026-12-07", firstSubmittedAt: first.firstSubmittedAt }, now: new Date("2026-12-20T07:00:00Z") });
    assert.deepEqual(Object.keys(again), ["submittedAt"]);
  });

  test("hours: given per line, else from start and end; summed", () => {
    const { lines, total } = computeHours([
      { hoursSpent: 2.5 },
      { hoursSpent: 0, startTime: "2026-12-07T04:00:00Z", endTime: "2026-12-07T05:45:00Z" },
      { hoursSpent: 0 },
    ]);
    assert.deepEqual(lines, [2.5, 1.75, 0]);
    assert.equal(total, 4.25);
  });

  test("report fields: plan names map to the stored ones; only those sent", () => {
    assert.deepEqual(reportTexts({ completedWork: " Done ", challenges: "VPN", workDescription: "Billing" }), {
      workCompleted: "Done",
      blockers: "VPN",
      workDescription: "Billing",
    });
    assert.deepEqual(reportTexts({ workCompleted: "Old client" }), { workCompleted: "Old client" });
    assert.throws(() => reportTexts({ nextDayPlan: "x".repeat(3001) }), /3000/);
  });

  test("editing: a draft or a revision, by its owner, on any day", () => {
    const me = { _id: id() };
    assert.doesNotThrow(() => assertCanEdit({ report: { employee: me._id, overallStatus: "Revision Required", reportDate: "2026-01-01" }, employee: me }));
    assert.doesNotThrow(() => assertCanEdit({ report: { employee: me._id, overallStatus: "Draft" }, employee: me }));
    assert.throws(() => assertCanEdit({ report: { employee: me._id, overallStatus: "Submitted" }, employee: me }), (e) => e.statusCode === 403);
    assert.throws(() => assertCanEdit({ report: { employee: id(), overallStatus: "Draft" }, employee: me }), (e) => e.statusCode === 404);
  });

  test("expected: working days only, not on full-day leave; half-day still expects one", () => {
    // 2026-12-06 is a Sunday; 2026-12-08 a holiday.
    const calendar = makeCalendar({ workingDays: [1, 2, 3, 4, 5, 6], holidays: [{ date: "2026-12-08", name: "Holiday" }] });
    const leaveDays = leaveDayMap(
      [
        { startDate: new Date("2026-12-09T00:00:00Z"), endDate: new Date("2026-12-09T00:00:00Z"), dayType: "FullDay" },
        { startDate: new Date("2026-12-10T00:00:00Z"), endDate: new Date("2026-12-10T00:00:00Z"), dayType: "HalfDay" },
      ],
      "2026-12-01",
      "2026-12-31"
    );
    const expected = (date, extra = {}) => isDarExpected({ date, calendar, leaveDays, ...extra });
    assert.equal(expected("2026-12-06"), false);
    assert.equal(expected("2026-12-07"), true);
    assert.equal(expected("2026-12-08"), false);
    assert.equal(expected("2026-12-09"), false);
    assert.equal(expected("2026-12-10"), true);
    assert.equal(expected("2026-12-07", { joiningDate: "2026-12-08" }), false);
    assert.equal(expected("2026-12-11", { exitDate: "2026-12-10" }), false);
  });

  test("day status: missing only after the deadline", () => {
    const deadline = new Date("2026-12-08T05:30:00Z");
    const before = new Date("2026-12-08T05:00:00Z");
    const after = new Date("2026-12-08T06:00:00Z");
    assert.equal(dayStatus({ expected: true, report: null, deadline, now: before }), "due");
    assert.equal(dayStatus({ expected: true, report: null, deadline, now: after }), "missing");
    assert.equal(dayStatus({ expected: true, report: { overallStatus: "Draft" }, deadline, now: after }), "missing");
    assert.equal(dayStatus({ expected: false, report: null, deadline, now: after }), "not_expected");
    assert.equal(dayStatus({ expected: false, report: { overallStatus: "Submitted" }, deadline, now: after }), "submitted");
    assert.equal(dayStatus({ expected: true, report: { overallStatus: "Revision Required" }, deadline, now: after }), "revision");
  });
});

describe("DAR controller", () => {
  afterEach(() => mock.restoreAll());

  const employee = { _id: id(), company: id(), department: "Engineering" };
  const user = { _id: id() };
  const base = { user, employee, permissions: DEFAULT_ROLE_PERMISSIONS.employee };

  const stubCreate = () => {
    const created = [];
    mock.method(Company, "findById", () => chain({ darDeadlineTime: "11:00" }));
    mock.method(DailyReport, "create", async (doc) => {
      created.push(doc);
      return { ...doc, populate: async () => {} };
    });
    return created;
  };

  test("a draft needs no lines and gets no deadline", async () => {
    const created = stubCreate();
    const out = await run(createReport, { ...base, body: { reportDate: todayStr(), draft: true, workDescription: "Started" } });
    assert.equal(out.status, 201, out.body.message);
    assert.equal(created[0].overallStatus, "Draft");
    assert.equal(created[0].deadline, undefined);
    assert.equal(created[0].history[0].action, "draft_saved");
  });

  test("submitting a past day after its deadline is marked late; hours computed", async () => {
    const created = stubCreate();
    const out = await run(createReport, {
      ...base,
      body: {
        reportDate: addDays(todayStr(), -3),
        tasks: [{ taskNameSnapshot: "Billing fixes", startTime: "2026-12-01T04:00:00Z", endTime: "2026-12-01T06:30:00Z" }],
        completedWork: "Fixed rounding",
      },
    });
    assert.equal(out.status, 201, out.body.message);
    const doc = created[0];
    assert.equal(doc.overallStatus, "Submitted");
    assert.equal(doc.isLate, true);
    assert.equal(doc.totalHours, 2.5);
    assert.equal(doc.tasks[0].hoursSpent, 2.5);
    assert.equal(doc.workCompleted, "Fixed rounding");
  });

  test("submitting needs a line; a future date and more than 24 hours are refused", async () => {
    stubCreate();
    assert.equal((await run(createReport, { ...base, body: { reportDate: todayStr(), tasks: [] } })).status, 400);
    assert.equal((await run(createReport, { ...base, body: { reportDate: addDays(todayStr(), 1), draft: true } })).status, 400);
    const big = await run(createReport, { ...base, body: { reportDate: todayStr(), tasks: [{ title: "A", hoursSpent: 20 }, { title: "B", hoursSpent: 6 }] } });
    assert.equal(big.status, 400);
    assert.match(big.body.message, /24/);
  });

  test("a report sent back for revision is resubmitted on a later day, keeping its late flag", async () => {
    const saved = [];
    const report = {
      _id: id(),
      employee: employee._id,
      reportDate: addDays(todayStr(), -5),
      overallStatus: "Revision Required",
      firstSubmittedAt: new Date("2026-01-01"),
      isLate: false,
      tasks: [{ taskNameSnapshot: "Billing", hoursSpent: 3, review: { status: "Revision Required" } }],
      history: [],
      save: async function () {
        saved.push(this);
      },
      populate: async () => {},
    };
    mock.method(DailyReport, "findById", async () => report);
    mock.method(Company, "findById", () => chain({ darDeadlineTime: "11:00" }));
    const out = await run(updateReport, { ...base, params: { id: String(report._id) }, body: { challenges: "Data was late" } });
    assert.equal(out.status, 200, out.body.message);
    assert.equal(report.overallStatus, "Submitted");
    assert.equal(report.isLate, false);
    assert.equal(report.blockers, "Data was late");
    assert.equal(report.tasks[0].review.status, "Pending");
    assert.deepEqual(report.history.map((h) => [h.action, h.fromStatus, h.toStatus]), [["resubmitted", "Revision Required", "Submitted"]]);
  });

  test("a submitted report can't be edited", async () => {
    mock.method(DailyReport, "findById", async () => ({ _id: id(), employee: employee._id, overallStatus: "Submitted", tasks: [], history: [] }));
    const out = await run(updateReport, { ...base, params: { id: String(id()) }, body: { challenges: "x" } });
    assert.equal(out.status, 403);
  });

  test("listing: an employee sees only their own; others' drafts are never listed", async () => {
    let filter;
    mock.method(DailyReport, "find", (f) => {
      filter = f;
      return chain([]);
    });
    const out = await run(listReports, { ...base, query: {} });
    assert.equal(out.status, 200);
    assert.deepEqual(filter.employee.$in.map(String), [String(employee._id)]);
    assert.ok(filter.$or.some((c) => c.overallStatus?.$ne === "Draft"));
    const other = await run(listReports, { ...base, query: { employee: String(id()) } });
    assert.equal(other.status, 403);
  });

  test("a manager can't review their own report", async () => {
    const manager = { _id: id() };
    mock.method(DailyReport, "findById", async () => ({ _id: id(), employee: manager._id, overallStatus: "Submitted", tasks: { id: () => null } }));
    mock.method(Employee, "find", () => chain([]));
    const out = await run(reviewTask, {
      user: { _id: id() },
      employee: manager,
      permissions: DEFAULT_ROLE_PERMISSIONS.manager,
      params: { id: String(id()), taskEntryId: String(id()) },
      body: { action: "Approved" },
    });
    assert.equal(out.status, 403);
    assert.match(out.body.message, /your own/);
  });
});
