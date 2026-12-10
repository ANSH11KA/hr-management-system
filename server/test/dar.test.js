import fs from "node:fs";
// Daily Activity Reports, part 1: deadline and late flag, hours, drafts,
// editing after the day, expected days, scope and no self-review
// (darRules and the controller with stubbed models).
import { afterEach, beforeEach, describe, mock, test } from "node:test";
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
  assertCanAttachToReport,
  assertCanRemoveFromReport,
  assertCanReviewReport,
  assertReviewRemarks,
  lineRemarksMap,
  reviewOutcome,
} from "../src/modules/daily-reports/services/darRules.js";
import { buildDarNotifications } from "../src/modules/daily-reports/services/darNotifications.js";
import { reviewReport } from "../src/modules/daily-reports/controllers/darReview.js";
import Notification, { DAR_NOTIFICATION_TYPES } from "../src/modules/notifications/models/Notification.js";
import { makeCalendar } from "../src/modules/attendance/services/workCalendar.js";
import { createReport, listReports, updateReport } from "../src/modules/reports/controllers/report.js";
import DailyReport from "../src/modules/daily-reports/models/DailyReport.js";
import Company from "../src/modules/organization/models/Company.js";
import Employee from "../src/modules/employees/models/Employee.js";
import { DEFAULT_ROLE_PERMISSIONS } from "../src/modules/users/permissionDefaults.js";
import { todayStr } from "../src/shared/utils/time.js";
import { addDays } from "../src/shared/utils/rules.js";
import { routeSource } from "./helpers/routeSource.js";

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
  // Notification delivery (darNotifications) stays off the database.
  beforeEach(() => {
    mock.method(Employee, "findById", () => chain(null));
    mock.method(Notification, "insertMany", async () => []);
  });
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

  test("saving keeps each line's _id (work breakdown entries stay attached), never for two lines", async () => {
    const A = id();
    const B = id();
    const report = {
      _id: id(),
      employee: employee._id,
      reportDate: addDays(todayStr(), -1),
      overallStatus: "Draft",
      tasks: [
        { _id: A, taskNameSnapshot: "Billing", hoursSpent: 1, review: { status: "Pending" } },
        { _id: B, taskNameSnapshot: "Calls", hoursSpent: 1, review: { status: "Pending" } },
      ],
      history: [],
      save: async () => {},
      populate: async () => {},
    };
    mock.method(DailyReport, "findById", async () => report);
    mock.method(Company, "findById", () => chain({ darDeadlineTime: "11:00" }));
    const out = await run(updateReport, {
      ...base,
      params: { id: String(report._id) },
      body: {
        draft: true,
        tasks: [
          { _id: String(B), taskNameSnapshot: "Calls, renamed", hoursSpent: 1 },
          { taskNameSnapshot: "New work", hoursSpent: 1 },
          { _id: String(A), taskNameSnapshot: "Billing", hoursSpent: 1 },
          { _id: String(A), taskNameSnapshot: "Billing", hoursSpent: 1 },
        ],
      },
    });
    assert.equal(out.status, 200, out.body.message);
    const ids = report.tasks.map((line) => (line._id ? String(line._id) : null));
    assert.deepEqual(ids, [String(B), null, String(A), null]);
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

  test("line-by-line review is gone; older line reviews stay on the report", () => {
    const routes = routeSource();
    assert.doesNotMatch(routes, /\/reports\/:id\/tasks\/:taskEntryId\/(review|reopen)/);
    // The stored per-line review is still part of each line, so old data reads back.
    assert.ok(DailyReport.schema.path("tasks").schema.path("review.status"));
  });});

describe("DAR review rules", () => {
  const owner = { _id: id() };
  const reviewer = { _id: id() };
  const report = { employee: owner._id, overallStatus: "Submitted", attachments: [] };

  test("one decision on the whole report", () => {
    assert.deepEqual(reviewOutcome("revision"), { status: "Revision Required", action: "revision_requested", lineStatus: "Revision Required" });
    assert.equal(reviewOutcome("approved").status, "Approved");
    assert.equal(reviewOutcome("rejected").status, "Rejected");
    assert.throws(() => reviewOutcome("maybe"), (e) => e.statusCode === 400);
  });

  test("in scope, waiting for review, never one's own", () => {
    assert.doesNotThrow(() => assertCanReviewReport({ report, employee: reviewer, level: "team", employeeIds: [reviewer._id, owner._id] }));
    assert.doesNotThrow(() => assertCanReviewReport({ report, employee: null, level: "org", employeeIds: null }));
    assert.throws(() => assertCanReviewReport({ report, employee: owner, level: "org", employeeIds: null }), /your own/);
    assert.throws(() => assertCanReviewReport({ report, employee: reviewer, level: "team", employeeIds: [reviewer._id] }), /hierarchy/);
    assert.throws(() => assertCanReviewReport({ report: { ...report, overallStatus: "Approved" }, employee: reviewer, level: "org", employeeIds: null }), (e) => e.statusCode === 409);
    // An older report reviewed line by line can still be decided.
    assert.doesNotThrow(() => assertCanReviewReport({ report: { ...report, overallStatus: "Under Review" }, employee: reviewer, level: "org", employeeIds: null }));
  });

  test("remarks are required unless approving; line remarks must match lines", () => {
    assert.doesNotThrow(() => assertReviewRemarks("approved", ""));
    assert.throws(() => assertReviewRemarks("revision", ""), /remarks/i);
    const lines = [{ _id: id() }, { _id: id() }];
    const map = lineRemarksMap([{ taskEntryId: String(lines[0]._id), remarks: " Add the ticket number " }, { taskEntryId: String(lines[1]._id), remarks: "" }], lines);
    assert.deepEqual([...map.entries()], [[String(lines[0]._id), "Add the ticket number"]]);
    assert.throws(() => lineRemarksMap([{ taskEntryId: String(id()), remarks: "x" }], lines), /isn't in this report/);
  });

  test("files: the owner adds until decided, removes their own while editable", () => {
    assert.doesNotThrow(() => assertCanAttachToReport({ report, employee: owner }));
    assert.throws(() => assertCanAttachToReport({ report, employee: reviewer }), (e) => e.statusCode === 403);
    assert.throws(() => assertCanAttachToReport({ report: { ...report, overallStatus: "Approved" }, employee: owner }), (e) => e.statusCode === 400);
    const full = { ...report, attachments: Array.from({ length: 10 }, () => ({})) };
    assert.throws(() => assertCanAttachToReport({ report: full, employee: owner }), /At most 10/);
    const file = { uploadedBy: owner._id };
    const user = { _id: owner._id };
    assert.doesNotThrow(() => assertCanRemoveFromReport({ report: { ...report, overallStatus: "Draft" }, attachment: file, user }));
    assert.throws(() => assertCanRemoveFromReport({ report, attachment: file, user }), (e) => e.statusCode === 400);
    assert.throws(() => assertCanRemoveFromReport({ report: { ...report, overallStatus: "Draft" }, attachment: file, user: { _id: id() } }), (e) => e.statusCode === 403);
  });

  test("notifications: submitted to the manager (or HR), decisions to the employee, never the actor", () => {
    const people = { employeeUserId: String(id()), employeeName: "Asha", managerUserId: String(id()) };
    const r = { _id: id(), reportDate: "2026-12-07", isLate: true };
    const sub = buildDarNotifications({ event: "submitted", report: r, people, actorUserId: people.employeeUserId });
    assert.deepEqual(sub.map((n) => n.recipient), [people.managerUserId]);
    assert.match(sub[0].message, /late/);
    const hr = buildDarNotifications({ event: "resubmitted", report: r, people: { ...people, managerUserId: null } });
    assert.deepEqual(hr.map((n) => n.recipientRole), ["hr"]);
    const rev = buildDarNotifications({ event: "revision", report: r, people, actorUserId: people.managerUserId, remarks: "Add hours" });
    assert.deepEqual(rev.map((n) => n.recipient), [people.employeeUserId]);
    assert.match(rev[0].message, /Add hours/);
    for (const event of ["submitted", "resubmitted", "approved", "rejected", "revision"]) {
      for (const n of buildDarNotifications({ event, report: r, people })) assert.ok(DAR_NOTIFICATION_TYPES.includes(n.type), n.type);
    }
  });

  test("bell links open the owner's own reports (also a manager's own DAR) and the reviewer's team list", () => {
    const people = { employeeUserId: String(id()), employeeName: "A manager", managerUserId: String(id()) };
    const r = { _id: id(), reportDate: "2026-12-07" };
    for (const event of ["revision", "rejected", "approved"]) {
      assert.equal(buildDarNotifications({ event, report: r, people })[0].link, `/reports?report=${r._id}&tab=mine`);
    }
    assert.equal(buildDarNotifications({ event: "submitted", report: r, people })[0].link, `/reports?report=${r._id}&tab=team`);
  });
});

describe("DAR review controller", () => {
  afterEach(() => mock.restoreAll());

  const manager = { _id: id() };
  const owner = { _id: id(), manager: manager._id };
  const lineId = id();
  const stored = () => ({
    _id: id(),
    employee: owner._id,
    reportDate: "2026-12-07",
    overallStatus: "Submitted",
    tasks: [{ _id: lineId, taskNameSnapshot: "Billing", review: { status: "Pending", reviewHistory: [] } }],
  });

  test("the manager sends a report back for revision with a line remark; the employee is notified", async () => {
    const report = stored();
    const sent = [];
    let update;
    mock.method(DailyReport, "findById", async () => report);
    mock.method(Employee, "find", () => chain([{ _id: owner._id }]));
    mock.method(Employee, "findById", () => chain({ _id: owner._id, user: { _id: id(), name: "Asha" }, manager: null }));
    mock.method(Notification, "insertMany", async (docs) => sent.push(...docs));
    mock.method(DailyReport, "findOneAndUpdate", async (filter, u) => {
      update = u;
      return filter.overallStatus === report.overallStatus ? { ...report, ...u.$set } : null;
    });
    const out = await run(reviewReport, {
      user: { _id: id() },
      employee: manager,
      permissions: DEFAULT_ROLE_PERMISSIONS.manager,
      params: { id: String(report._id) },
      body: { decision: "revision", remarks: "Hours look low", lineRemarks: [{ taskEntryId: String(lineId), remarks: "Which ticket?" }] },
    });
    assert.equal(out.status, 200, out.body.message);
    assert.equal(update.$set.overallStatus, "Revision Required");
    assert.equal(update.$set.tasks[0].review.remarks, "Which ticket?");
    assert.equal(update.$set.tasks[0].review.status, "Revision Required");
    assert.deepEqual([update.$push.history.action, update.$push.history.fromStatus, update.$push.history.toStatus], ["revision_requested", "Submitted", "Revision Required"]);
    assert.ok(sent.some((n) => n.type === "DAR_REVISION_REQUESTED"));
  });

  test("rejecting without remarks is refused; one's own report is refused; a decided report is a conflict", async () => {
    const report = stored();
    mock.method(DailyReport, "findById", async () => report);
    mock.method(Employee, "find", () => chain([{ _id: owner._id }]));
    mock.method(DailyReport, "findOneAndUpdate", async () => null);
    const base = { user: { _id: id() }, employee: manager, permissions: DEFAULT_ROLE_PERMISSIONS.manager, params: { id: String(report._id) } };
    assert.equal((await run(reviewReport, { ...base, body: { decision: "rejected" } })).status, 400);
    const own = await run(reviewReport, { ...base, employee: owner, permissions: DEFAULT_ROLE_PERMISSIONS.hr, body: { decision: "approved" } });
    assert.equal(own.status, 403);
    assert.equal((await run(reviewReport, { ...base, body: { decision: "approved" } })).status, 409);
  });
});