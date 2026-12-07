// Performance review cycle: rules, notifications and the controller flow.
import { afterEach, beforeEach, describe, mock, test } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import {
  CRITERION_KEYS,
  FINALISER_NEEDED_MESSAGE,
  finaliseState,
  assertCanCancel,
  assertCanEvaluate,
  assertCanHrReview,
  assertCanSelfAssess,
  assertPeriod,
  averageRating,
  normaliseGoals,
  normalisePlan,
  normaliseRatings,
  overallRatingOf,
  periodKeyFor,
  periodOf,
  previousPeriodKey,
  viewFor,
} from "../src/modules/performance/services/performanceRules.js";
import { buildPerformanceNotifications } from "../src/modules/performance/services/performanceNotifications.js";
import PerformanceCycleReview from "../src/modules/performance/models/PerformanceCycleReview.js";
import Employee from "../src/modules/employees/models/Employee.js";
import Company from "../src/modules/organization/models/Company.js";
import Notification from "../src/modules/notifications/models/Notification.js";
import * as cycle from "../src/modules/performance/controllers/performanceCycle.js";

const id = () => new mongoose.Types.ObjectId();
const code = async (fn) => {
  try {
    await fn();
  } catch (error) {
    return error.statusCode ?? error.status;
  }
  return "no error";
};
const allRated = (rating = 4) => Object.fromEntries(CRITERION_KEYS.map((key) => [key, { rating }]));

describe("periods", () => {
  test("monthly and quarterly keys", () => {
    assert.deepEqual(periodOf("2026-02"), { cycle: "monthly", key: "2026-02", from: "2026-02-01", to: "2026-02-28" });
    assert.deepEqual(periodOf("2026-Q4"), { cycle: "quarterly", key: "2026-Q4", from: "2026-10-01", to: "2026-12-31" });
    assert.equal(periodKeyFor("2026-05-14", "quarterly"), "2026-Q2");
    assert.equal(periodKeyFor("2026-05-14"), "2026-05");
    assert.equal(previousPeriodKey("2026-01"), "2025-12");
    assert.equal(previousPeriodKey("2026-Q1"), "2025-Q4");
    assert.throws(() => periodOf("2026-13"), { statusCode: 400 });
  });

  test("the period follows the company's cycle and isn't in the future", () => {
    assert.throws(() => assertPeriod("2026-Q1", { cycle: "monthly", today: "2026-12-07" }), /monthly/);
    assert.throws(() => assertPeriod("2027-01", { cycle: "monthly", today: "2026-12-07" }), /future/);
    assert.equal(assertPeriod("2026-12", { cycle: "monthly", today: "2026-12-07" }).to, "2026-12-31");
  });
});

describe("ratings, goals and plans", () => {
  test("1 to 5, known criteria; submitting needs all eight", () => {
    assert.equal(normaliseRatings(allRated(), { requireAll: true }).length, 8);
    assert.throws(() => normaliseRatings({ quality: { rating: 6 } }), /1 to 5/);
    assert.throws(() => normaliseRatings({ charm: { rating: 3 } }), /Unknown criterion/);
    assert.throws(() => normaliseRatings({ quality: { rating: 4 } }, { requireAll: true }), /Task completion/);
    assert.deepEqual(normaliseRatings([{ criterion: "quality", rating: 3, comment: " ok " }]), [{ criterion: "quality", rating: 3, comment: "ok" }]);
  });

  test("the average is shown, the overall rating is set separately", () => {
    assert.equal(averageRating([{ rating: 4 }, { rating: 5 }, { rating: 4 }]), 4.3);
    assert.equal(averageRating([]), null);
    assert.throws(() => overallRatingOf(undefined, { required: true }), /required/);
    assert.equal(overallRatingOf("3"), 3);
  });

  test("goals and improvement plans", () => {
    assert.equal(normaliseGoals(undefined), undefined);
    assert.deepEqual(normaliseGoals([{ title: "Ship billing", targetDate: "2027-01-31" }])[0].status, "Not Started");
    assert.throws(() => normaliseGoals([{ title: "" }]), /title/);
    assert.throws(() => normalisePlan({ areas: "Estimates" }), /areas and the actions/);
    assert.equal(normalisePlan({ areas: "Estimates", actions: "Weekly check-ins", startDate: "2027-01-01", endDate: "2027-03-31" }).status, "Active");
    assert.equal(normalisePlan(null).required, false);
  });
});

describe("who may act", () => {
  const emp = id();
  const mgrEmp = id();
  const mgrUser = id();

  test("only the employee self-assesses, only while open", () => {
    assert.doesNotThrow(() => assertCanSelfAssess({ review: { employee: emp, status: "Self Assessment" }, employee: { _id: emp } }));
    assert.throws(() => assertCanSelfAssess({ review: { employee: emp, status: "Self Assessment" }, employee: { _id: mgrEmp } }), { statusCode: 404 });
    assert.throws(() => assertCanSelfAssess({ review: { employee: emp, status: "HR Review" }, employee: { _id: emp } }), { statusCode: 409 });
  });

  test("the evaluator has the employee in their team; HR falls back; never one's own", () => {
    const review = { employee: emp, status: "Manager Evaluation" };
    assert.deepEqual(assertCanEvaluate({ review, employee: { _id: mgrEmp }, canEvaluate: true, inTeam: true, isHr: false }), { viaFallback: false });
    assert.deepEqual(assertCanEvaluate({ review, employee: null, canEvaluate: false, inTeam: false, isHr: true }), { viaFallback: true });
    assert.throws(() => assertCanEvaluate({ review, employee: { _id: mgrEmp }, canEvaluate: true, inTeam: false, isHr: false }), { statusCode: 403 });
    assert.throws(() => assertCanEvaluate({ review, employee: { _id: emp }, canEvaluate: true, inTeam: true, isHr: true }), /own record/);
    assert.throws(() => assertCanEvaluate({ review: { ...review, status: "Completed" }, employee: { _id: mgrEmp }, canEvaluate: true, inTeam: true }), { statusCode: 409 });
  });

  test("HR's review is by someone other than the employee and the evaluator", () => {
    const review = { employee: emp, status: "HR Review", managerEvaluation: { by: mgrUser } };
    assert.doesNotThrow(() => assertCanHrReview({ review, user: { _id: id() }, employee: null, isHr: true }));
    assert.throws(() => assertCanHrReview({ review, user: { _id: mgrUser }, employee: null, isHr: true }), /other than the evaluator/);
    assert.throws(() => assertCanHrReview({ review, user: { _id: id() }, employee: { _id: emp }, isHr: true }), /own record/);
    assert.throws(() => assertCanHrReview({ review, user: { _id: id() }, employee: null, isHr: false }), { statusCode: 403 });
  });

  test("cancelling: not one's own, only open reviews", () => {
    assert.throws(() => assertCanCancel({ review: { employee: emp, status: "HR Review" }, employee: { _id: emp }, canManage: true }), { statusCode: 403 });
    assert.throws(() => assertCanCancel({ review: { employee: emp, status: "Completed" }, employee: null, canManage: true }), { statusCode: 409 });
  });

  test("the employee sees the evaluation only once completed", () => {
    const review = {
      employee: emp,
      status: "HR Review",
      managerEvaluation: { overallRating: 2, comments: "Needs work", submittedAt: new Date() },
      finalRating: null,
      history: [
        { action: "self_submitted", note: "" },
        { action: "evaluated", note: "secret" },
      ],
    };
    const mine = viewFor(review, { isEmployee: true });
    assert.equal(mine.managerEvaluation.hidden, true);
    assert.equal(mine.managerEvaluation.overallRating, undefined);
    assert.equal(mine.history[1].note, "");
    assert.equal(viewFor({ ...review, status: "Completed" }, { isEmployee: true }).managerEvaluation.comments, "Needs work");
    assert.equal(viewFor(review, { isEmployee: false }).managerEvaluation.comments, "Needs work");
  });
});

describe("notifications", () => {
  const review = { _id: id(), periodKey: "2026-11", managerEvaluation: {} };
  const people = { employeeUserId: id(), employeeName: "Asha", managerUserId: id(), evaluatorUserId: id() };

  test("each step goes to the next person, never to whoever acted", () => {
    assert.equal(buildPerformanceNotifications({ event: "opened", review, people })[0].recipient, String(people.employeeUserId));
    assert.equal(buildPerformanceNotifications({ event: "self_submitted", review, people })[0].recipient, String(people.managerUserId));
    assert.equal(buildPerformanceNotifications({ event: "self_submitted", review, people: { ...people, managerUserId: null } })[0].recipientRole, "hr");
    assert.equal(buildPerformanceNotifications({ event: "evaluated", review, people })[0].recipientRole, "hr");
    assert.equal(buildPerformanceNotifications({ event: "completed", review, people }).length, 2);
    assert.equal(buildPerformanceNotifications({ event: "completed", review, people, actorUserId: people.evaluatorUserId }).length, 1);
    assert.match(buildPerformanceNotifications({ event: "returned", review, people, note: "Add examples" })[0].message, /Add examples/);
    assert.equal(buildPerformanceNotifications({ event: "opened", review, people })[0].link, `/performance?review=${review._id}`);
  });

  test("an evaluation no other HR user can complete also goes to finalisers, not the evaluator", () => {
    const finaliser = id();
    const out = buildPerformanceNotifications({ event: "evaluated", review, people: { ...people, finaliserUserIds: [finaliser, people.evaluatorUserId] } });
    assert.deepEqual(out.map((n) => n.type), ["PERF_EVALUATED", "PERF_FINALISE_NEEDED"]);
    assert.equal(out[1].recipient, String(finaliser));
  });
});

// --------------------------------------------------
// Controller
// --------------------------------------------------

const runHandler = (handler, req) =>
  new Promise((resolve, reject) => {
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
    handler(req, res, (error) => (error ? resolve({ status: error.statusCode ?? error.status ?? 500, body: { message: error.message } }) : reject(new Error("next() without error"))));
  });

const chain = (value) => {
  const q = {
    select: () => q,
    populate: () => q,
    sort: () => q,
    limit: () => q,
    lean: () => q,
    session: () => q,
    then: (ok, ko) => Promise.resolve(value).then(ok, ko),
  };
  return q;
};

describe("controller", () => {
  const empId = id();
  const mgrEmpId = id();
  const hrUser = { _id: id() };
  const otherHrUser = { _id: id() };
  const mgrUser = { _id: id() };
  const empUser = { _id: id() };
  let stored;
  let updates;

  const reviewDoc = (fields) => ({
    _id: id(),
    employee: empId,
    status: "Self Assessment",
    periodKey: "2026-11",
    selfAssessment: { ratings: [], achievements: "", challenges: "", goalNotes: [] },
    managerEvaluation: { ratings: [], overallRating: null, comments: "", strengths: "", improvementAreas: "" },
    hrReview: {},
    improvementPlan: {},
    history: [],
    ...fields,
  });

  beforeEach(() => {
    updates = [];
    mock.method(Notification, "insertMany", async () => []);
    // Two HR users by default (one of them hrUser), no finalisers.
    mock.method(cycle.perfDeps, "hrHolders", async () => [String(hrUser._id), String(otherHrUser._id)]);
    mock.method(cycle.perfDeps, "finaliserHolders", async () => []);
    mock.method(Employee, "findById", (value) => chain({ _id: value, employmentStatus: "active", user: empUser._id, manager: null }));
    // empId reports to the manager.
    mock.method(Employee, "find", (filter) => chain(String(filter?.manager?.$in?.[0]) === String(mgrEmpId) ? [{ _id: empId }] : []));
    mock.method(Company, "findById", () => chain(null));
    mock.method(PerformanceCycleReview, "findById", async () => stored);
    mock.method(PerformanceCycleReview, "findOne", () => chain(null));
    mock.method(PerformanceCycleReview, "findOneAndUpdate", async (filter, update) => {
      updates.push({ filter, update });
      const statuses = filter.status?.$in || [filter.status];
      if (!statuses.includes(stored.status)) return null;
      const next = { ...stored };
      for (const [key, value] of Object.entries(update.$set)) {
        const [head, tail] = key.split(".");
        if (tail) next[head] = { ...next[head], [tail]: value };
        else next[head] = value;
      }
      stored = next;
      return next;
    });
  });
  afterEach(() => mock.restoreAll());

  const as = {
    employee: (extra) => ({ user: empUser, employee: { _id: empId }, permissions: ["performance.own.read", "performance.self.submit"], ...extra }),
    manager: (extra) => ({ user: mgrUser, employee: { _id: mgrEmpId }, permissions: ["performance.own.read", "performance.team.read", "performance.team.submit"], ...extra }),
    hr: (extra) => ({ user: hrUser, employee: null, permissions: ["performance.hr.manage"], ...extra }),
  };

  test("a manager opens a review for their team, not for themselves or a future month", async () => {
    mock.method(PerformanceCycleReview, "create", async (doc) => ({ _id: id(), ...doc }));
    const ok = await runHandler(cycle.openReview, { ...as.manager(), body: { employeeId: String(empId), periodKey: "2026-11" } });
    assert.equal(ok.status, 201);
    assert.equal(ok.body.review.history[0].action, "opened");
    assert.equal(ok.body.review.periodTo, "2026-11-30");
    const own = await runHandler(cycle.openReview, { ...as.manager(), body: { employeeId: String(mgrEmpId), periodKey: "2026-11" } });
    assert.equal(own.status, 403);
    const future = await runHandler(cycle.openReview, { ...as.manager(), body: { employeeId: String(empId), periodKey: "2099-01" } });
    assert.equal(future.status, 400);
  });

  test("self-assessment: saved, then submitted only with every criterion", async () => {
    stored = reviewDoc();
    const saved = await runHandler(cycle.saveSelfAssessment, { ...as.employee(), params: { id: String(stored._id) }, body: { ratings: { quality: { rating: 4 } }, achievements: "Billing" } });
    assert.equal(saved.status, 200);
    assert.equal(stored.status, "Self Assessment");
    const early = await runHandler(cycle.saveSelfAssessment, { ...as.employee(), params: { id: String(stored._id) }, body: { submit: true } });
    assert.equal(early.status, 400);
    const done = await runHandler(cycle.saveSelfAssessment, { ...as.employee(), params: { id: String(stored._id) }, body: { ratings: allRated(4), submit: true } });
    assert.equal(done.status, 200);
    assert.equal(stored.status, "Manager Evaluation");
    assert.equal(updates.at(-1).update.$push.history.action, "self_submitted");
  });

  test("the manager can't evaluate their own review; evaluates the team's", async () => {
    stored = reviewDoc({ employee: mgrEmpId, status: "Manager Evaluation" });
    const own = await runHandler(cycle.saveEvaluation, { ...as.manager(), params: { id: String(stored._id) }, body: { ratings: allRated(), overallRating: 4, submit: true } });
    assert.equal(own.status, 403);

    stored = reviewDoc({ status: "Manager Evaluation" });
    const missing = await runHandler(cycle.saveEvaluation, { ...as.manager(), params: { id: String(stored._id) }, body: { ratings: allRated(), submit: true } });
    assert.equal(missing.status, 400);
    const ok = await runHandler(cycle.saveEvaluation, {
      ...as.manager(),
      params: { id: String(stored._id) },
      body: { ratings: allRated(3), overallRating: 4, goals: [{ title: "Lead the release" }], improvementPlan: { areas: "Estimates", actions: "Weekly check-ins" }, submit: true },
    });
    assert.equal(ok.status, 200);
    assert.equal(stored.status, "HR Review");
    assert.equal(stored.managerEvaluation.averageRating, 3);
    assert.equal(stored.managerEvaluation.overallRating, 4);
    assert.equal(stored.goals[0].title, "Lead the release");
    assert.equal(stored.improvementPlan.required, true);
  });

  test("evaluating before the self-assessment needs saying so with a reason", async () => {
    stored = reviewDoc();
    const plain = await runHandler(cycle.saveEvaluation, { ...as.manager(), params: { id: String(stored._id) }, body: { ratings: allRated(), overallRating: 3 } });
    assert.equal(plain.status, 409);
    const skipped = await runHandler(cycle.saveEvaluation, { ...as.manager(), params: { id: String(stored._id) }, body: { skipSelf: true, skipNote: "On leave all month", ratings: allRated(), overallRating: 3 } });
    assert.equal(skipped.status, 200);
    assert.equal(stored.status, "Manager Evaluation");
    assert.deepEqual(updates.at(-1).update.$push.history.$each.map((h) => h.action), ["self_skipped", "evaluation_saved"]);
  });

  test("HR completes with a final rating, or returns with comments; not the evaluator", async () => {
    stored = reviewDoc({ status: "HR Review", managerEvaluation: { by: hrUser._id, overallRating: 4 } });
    const byEvaluator = await runHandler(cycle.hrReview, { ...as.hr(), params: { id: String(stored._id) }, body: { decision: "complete" } });
    assert.equal(byEvaluator.status, 403);

    stored = reviewDoc({ status: "HR Review", managerEvaluation: { by: mgrUser._id, overallRating: 4 } });
    const bare = await runHandler(cycle.hrReview, { ...as.hr(), params: { id: String(stored._id) }, body: { decision: "return" } });
    assert.equal(bare.status, 400);
    const returned = await runHandler(cycle.hrReview, { ...as.hr(), params: { id: String(stored._id) }, body: { decision: "return", comments: "Add examples" } });
    assert.equal(returned.status, 200);
    assert.equal(stored.status, "Manager Evaluation");

    stored = reviewDoc({ status: "HR Review", managerEvaluation: { by: mgrUser._id, overallRating: 4 } });
    const done = await runHandler(cycle.hrReview, { ...as.hr(), params: { id: String(stored._id) }, body: { decision: "complete", finalRating: 5 } });
    assert.equal(done.status, 200);
    assert.equal(stored.status, "Completed");
    assert.equal(stored.finalRating, 5);
  });

  test("finalise state: waiting for a finaliser only when no HR user other than the evaluator and employee", () => {
    const review = { status: "HR Review", managerEvaluation: { by: hrUser._id } };
    assert.equal(finaliseState({ review, hrHolderIds: [String(hrUser._id), String(otherHrUser._id)] }).needsFinaliser, false);
    const alone = finaliseState({ review, hrHolderIds: [String(hrUser._id)] });
    assert.equal(alone.needsFinaliser, true);
    assert.equal(alone.message, FINALISER_NEEDED_MESSAGE);
    // The other HR user is the employee: still waiting.
    assert.equal(finaliseState({ review, hrHolderIds: [String(hrUser._id), String(empUser._id)], employeeUserId: empUser._id }).needsFinaliser, true);
    assert.equal(finaliseState({ review: { ...review, status: "Completed" }, hrHolderIds: [] }).needsFinaliser, false);
  });

  test("the only HR user evaluated: the review waits for a finaliser, who completes it", async () => {
    mock.method(cycle.perfDeps, "hrHolders", async () => [String(hrUser._id)]);
    const finaliser = { _id: id() };
    const asFinaliser = (extra) => ({ user: finaliser, employee: { _id: id() }, permissions: ["performance.review.finalise"], ...extra });

    stored = reviewDoc({ status: "HR Review", managerEvaluation: { by: hrUser._id, overallRating: 4 } });
    const byEvaluator = await runHandler(cycle.hrReview, { ...as.hr(), params: { id: String(stored._id) }, body: { decision: "complete", finalRating: 4 } });
    assert.equal(byEvaluator.status, 403);
    assert.match(byEvaluator.body.message, /performance\.review\.finalise/);

    // The finaliser sees it although it's outside their scope, with the message.
    stored.populate = async () => stored;
    stored.toObject = () => ({ ...stored });
    mock.method(Employee, "findById", () => chain(null));
    const seen = await runHandler(cycle.getReview, { ...asFinaliser(), params: { id: String(stored._id) } });
    assert.equal(seen.status, 200, seen.body?.message);
    assert.equal(seen.body.finalising.needsFinaliser, true);

    const done = await runHandler(cycle.hrReview, { ...asFinaliser(), params: { id: String(stored._id) }, body: { decision: "complete", finalRating: 4 } });
    assert.equal(done.status, 200);
    assert.equal(stored.status, "Completed");
    assert.equal(updates.at(-1).update.$set["hrReview.viaFinaliser"], true);
    assert.equal(updates.at(-1).update.$push.history.viaFinaliser, true);
  });

  test("a finaliser can't step in while another HR user can complete it, nor on their own review", async () => {
    const finaliser = { _id: id() };
    stored = reviewDoc({ status: "HR Review", managerEvaluation: { by: hrUser._id, overallRating: 4 } });
    const early = await runHandler(cycle.hrReview, { user: finaliser, employee: { _id: id() }, permissions: ["performance.review.finalise"], params: { id: String(stored._id) }, body: { decision: "complete", finalRating: 4 } });
    assert.equal(early.status, 403);
    assert.match(early.body.message, /Another HR user/);

    mock.method(cycle.perfDeps, "hrHolders", async () => [String(hrUser._id)]);
    const own = await runHandler(cycle.hrReview, { user: empUser, employee: { _id: empId }, permissions: ["performance.review.finalise"], params: { id: String(stored._id) }, body: { decision: "complete", finalRating: 4 } });
    assert.equal(own.status, 403);
    assert.equal(stored.status, "HR Review");
  });

  test("the employee sees their own review without the evaluation; nobody else's", async () => {
    stored = reviewDoc({ status: "HR Review", managerEvaluation: { overallRating: 2, comments: "x", submittedAt: new Date() } });
    stored.populate = async () => stored;
    // No employee profile to compute facts from: facts is null.
    mock.method(Employee, "findById", () => chain(null));
    stored.toObject = () => ({ ...stored });
    const mine = await runHandler(cycle.getReview, { ...as.employee(), params: { id: String(stored._id) } });
    assert.equal(mine.status, 200);
    assert.equal(mine.body.facts, null);
    assert.equal(mine.body.review.managerEvaluation.hidden, true);
    const other = await runHandler(cycle.getReview, { ...as.employee({ employee: { _id: id() } }), params: { id: String(stored._id) } });
    assert.equal(other.status, 404);
  });

  test("a cancel needs a reason and isn't by the employee", async () => {
    stored = reviewDoc({ status: "Manager Evaluation" });
    const noReason = await runHandler(cycle.cancelReview, { ...as.manager(), params: { id: String(stored._id) }, body: {} });
    assert.equal(noReason.status, 400);
    const ok = await runHandler(cycle.cancelReview, { ...as.manager(), params: { id: String(stored._id) }, body: { reason: "Moved team mid-month" } });
    assert.equal(ok.status, 200);
    assert.equal(stored.status, "Cancelled");
  });
});

describe("earlier daily ratings", () => {
  test("daily rating entry is retired (410); the routes use permissions", async () => {
    const { dailyReviewRetired } = await import("../src/modules/performance/controllers/performance.js");
    const out = await runHandler(dailyReviewRetired, {});
    assert.equal(out.status, 410);
    const fs = await import("node:fs");
    const routes = fs.readFileSync(new URL("../src/routes/index.js", import.meta.url), "utf8");
    assert.match(routes, /r\.post\("\/performance\/manager\/daily", protect, perfTeamSubmit, performance\.dailyReviewRetired\)/);
  });
});
