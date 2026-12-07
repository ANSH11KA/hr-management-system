// Performance report: rows, totals, department comparison, CSV with
// "No data", and scope.
import { afterEach, describe, mock, test } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import { buildPerformanceReport, byDepartment, performanceReportCsv, reportRow, reportTotals } from "../src/modules/performance/services/performanceReport.js";
import { factsFrom } from "../src/modules/performance/services/performanceFacts.js";
import Employee from "../src/modules/employees/models/Employee.js";
import PerformanceCycleReview from "../src/modules/performance/models/PerformanceCycleReview.js";

const id = () => new mongoose.Types.ObjectId();
const person = (fields = {}) => ({ _id: id(), employeeId: "E1", personal: { firstName: "Asha", lastName: "Rao" }, department: "Billing", ...fields });
const noFacts = () => factsFrom({ tasks: [], attendance: [], darDays: [], today: "2026-11-30" });

describe("rows and totals", () => {
  test("a completed review shows its ratings; no review shows nothing", () => {
    const done = reportRow(
      person(),
      {
        _id: id(),
        status: "Completed",
        selfAssessment: { submittedAt: new Date() },
        managerEvaluation: { averageRating: 3.9, overallRating: 4, submittedAt: new Date(), ratings: [{ criterion: "quality", rating: 5 }] },
        finalRating: 5,
        goals: [{ title: "x" }],
        improvementPlan: { required: true, status: "Active" },
      },
      noFacts()
    );
    assert.equal(done.finalRating, 5);
    assert.equal(done.criteria.quality, 5);
    assert.equal(done.criteria.teamwork, null);
    assert.equal(done.improvementPlan, "Active");

    const none = reportRow(person(), undefined, noFacts());
    assert.equal(none.status, "Not opened");
    assert.equal(none.overallRating, null);
    assert.equal(none.finalRating, null);
  });

  test("the overall rating counts only once submitted, the final only once completed", () => {
    const draft = reportRow(person(), { status: "Manager Evaluation", managerEvaluation: { overallRating: 2 }, finalRating: null }, null);
    assert.equal(draft.overallRating, null);
    const hr = reportRow(person(), { status: "HR Review", managerEvaluation: { overallRating: 2, submittedAt: new Date() }, finalRating: 4 }, null);
    assert.equal(hr.overallRating, 2);
    assert.equal(hr.finalRating, null);
  });

  test("totals skip missing values instead of counting zero", () => {
    const rows = [
      { ...reportRow(person(), { status: "Completed", managerEvaluation: {}, finalRating: 4 }, null), facts: { tasks: { onTimeRate: 80 }, attendance: { punctualityRate: null }, dar: { submissionRate: 90 } } },
      { ...reportRow(person({ department: "Sales" }), undefined, null), facts: { tasks: { onTimeRate: null }, attendance: { punctualityRate: null }, dar: { submissionRate: 70 } } },
    ];
    const totals = reportTotals(rows);
    assert.equal(totals.averageFinalRating, 4);
    assert.equal(totals.onTimeRate, 80);
    assert.equal(totals.punctualityRate, null);
    assert.equal(totals.darSubmissionRate, 80);
    assert.deepEqual(totals.byStatus, { Completed: 1, "Not opened": 1 });
    assert.equal(totals.ratingSpread[4], 1);
    assert.deepEqual(byDepartment(rows).map((d) => [d.department, d.employees]), [["Billing", 1], ["Sales", 1]]);
  });

  test("CSV shows No data for missing ratings and facts", () => {
    const csv = performanceReportCsv({ period: "2026-11", rows: [reportRow(person(), undefined, noFacts())] });
    const [header, line] = csv.trim().split(/\r?\n/);
    assert.match(header, /On-time rate/);
    assert.match(line, /Not opened/);
    assert.match(line, /No data/);
    assert.doesNotMatch(line, /,0%/);
  });
});

describe("building", () => {
  afterEach(() => mock.restoreAll());
  const chain = (value) => {
    const q = { select: () => q, populate: () => q, sort: () => q, limit: () => q, lean: () => q, then: (ok, ko) => Promise.resolve(value).then(ok, ko) };
    return q;
  };

  test("an employee without team scope gets 403", async () => {
    await assert.rejects(buildPerformanceReport({ period: "2026-11" }, { permissions: ["performance.own.read"], employee: { _id: id() } }), { statusCode: 403 });
  });

  test("a future period is refused", async () => {
    await assert.rejects(buildPerformanceReport({ period: "2099-01" }, { permissions: ["performance.hr.manage"], employee: null }), { statusCode: 400 });
  });

  test("the team report covers the reports, not the manager", async () => {
    const mgr = { _id: id() };
    const report = id();
    const filters = [];
    mock.method(Employee, "find", (filter) => {
      filters.push(filter);
      // getSubordinateIds: one level of reports.
      if (filter.manager) return chain(String(filter.manager.$in[0]) === String(mgr._id) ? [{ _id: report }] : []);
      return chain([person({ _id: report })]);
    });
    mock.method(PerformanceCycleReview, "find", () => chain([]));
    const out = await buildPerformanceReport(
      { period: "2026-11" },
      { permissions: ["performance.team.read"], employee: mgr, now: new Date("2026-12-07T10:00:00Z"), loadFacts: async (people) => new Map(people.map((p) => [String(p._id), null])) }
    );
    const peopleFilter = filters.find((filter) => filter.$or);
    assert.deepEqual(peopleFilter._id.$in.map(String), [String(report)]);
    assert.equal(out.rows.length, 1);
    assert.equal(out.scope, "team");
    assert.equal(out.rows[0].status, "Not opened");  });
});
