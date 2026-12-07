// Performance review cycle (rules: performance/services/performanceRules.js).
// Scope: own (performance.own.read), team (performance.team.read: direct
// and indirect reports), organisation (performance.hr.manage).
import PerformanceCycleReview from "../models/PerformanceCycleReview.js";
import Employee from "../../employees/models/Employee.js";
import Company from "../../organization/models/Company.js";
import { wrap } from "../../../shared/utils/wrap.js";
import { bool, objectId, oneOf, text } from "../../../shared/validation/inputs.js";
import { todayStr } from "../../../shared/utils/time.js";
import { getSubordinateIds, inScope, sameId, scopedEmployeeIds } from "../../employees/services/teamScope.js";
import { notifyPerformanceEvent } from "../services/performanceNotifications.js";
import { loadPerformanceFacts } from "../services/performanceFacts.js";
import { buildPerformanceReport, performanceReportCsv } from "../services/performanceReport.js";
import { sendCsv } from "../../../shared/utils/csv.js";
import { findUsersWithPermission } from "../../users/services/permissionService.js";
import {
  CRITERIA,
  OPEN_STATUSES,
  REVIEW_STATUSES,
  assertCanCancel,
  assertCanEvaluate,
  assertCanHrReview,
  assertCanSelfAssess,
  assertPeriod,
  averageRating,
  finaliseState,
  normaliseGoals,
  normalisePlan,
  normaliseRatings,
  overallRatingOf,
  previousPeriodKey,
  viewFor,
} from "../services/performanceRules.js";

const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const ACTIVE = ["active", "probation"];

const perfScope = (req) =>
  scopedEmployeeIds({ permissions: req.permissions, employee: req.employee, org: "performance.hr.manage", team: "performance.team.read", includeInactive: true });

const has = (req, code) => (req.permissions || []).includes(code);
const isHr = (req) => has(req, "performance.hr.manage");
const canFinalise = (req) => has(req, "performance.review.finalise");

// Lookups tests can replace.
export const perfDeps = {
  hrHolders: () => findUsersWithPermission("performance.hr.manage"),
  finaliserHolders: () => findUsersWithPermission("performance.review.finalise"),
};

const employeeUserOf = async (review) => {
  const populated = review.employee?.user;
  if (populated) return populated._id ?? populated;
  return (await Employee.findById(review.employee?._id ?? review.employee).select("user").lean())?.user ?? null;
};

// Whether the review waits for a finaliser (no HR user other than the
// evaluator and the employee); hrHolderIds can be passed in for lists.
const finalisingFor = async (review, hrHolderIds) =>
  finaliseState({ review, hrHolderIds: hrHolderIds ?? (await perfDeps.hrHolders()), employeeUserId: await employeeUserOf(review) });

const inTeam = async (req, employeeId) => {
  if (!req.employee) return false;
  const ids = await getSubordinateIds(req.employee._id, { includeInactive: true });
  return ids.some((id) => sameId(id, employeeId));
};

const entry = (req, action, fromStatus, toStatus, extra = {}) => ({
  action,
  fromStatus,
  toStatus,
  by: req.user._id,
  byEmployee: req.employee?._id || null,
  at: new Date(),
  ...extra,
});

const person = { select: "employeeId personal.firstName personal.lastName department designation user manager", populate: { path: "user", select: "name" } };
const populateReview = (query) =>
  query
    .populate({ path: "employee", ...person })
    .populate("managerEvaluation.by", "name")
    .populate("hrReview.by", "name")
    .populate("history.by", "name");

const cycleFor = async (employee) => {
  if (!employee?.company) return "monthly";
  const company = await Company.findById(employee.company).select("performanceCycle").lean();
  return company?.performanceCycle || "monthly";
};

// Sent ratings replace the saved ones; omitted, the saved ones stay.
// Submitting needs every criterion rated either way.
const ratingsFrom = (sent, saved, submit) => {
  const plain = (saved || []).map((r) => ({ criterion: r.criterion, rating: r.rating, comment: r.comment || "" }));
  return normaliseRatings(sent === undefined ? plain : sent, { requireAll: submit });
};

const isOwn = (req, review) => sameId(review.employee, req.employee);

// The review as the viewer may see it (the employee sees the evaluation
// only once completed).
const shown = (req, review) => {
  const plain = typeof review.toObject === "function" ? review.toObject() : review;
  return viewFor(plain, { isEmployee: isOwn(req, plain) });
};

const loadVisible = async (req) => {
  objectId(req.params.id, { label: "Review", required: true });
  const review = await PerformanceCycleReview.findById(req.params.id);
  if (!review) throw fail(404, "Review not found.");
  const { employeeIds } = await perfScope(req);
  // A finaliser sees reviews waiting for HR, whatever their scope.
  if (!inScope(employeeIds, review.employee) && !(canFinalise(req) && review.status === "HR Review")) throw fail(404, "Review not found.");
  return review;
};

// Moves the review from `from` to `to` only if nobody else did first.
const transition = async (review, from, set, history) => {
  const updated = await PerformanceCycleReview.findOneAndUpdate(
    { _id: review._id, status: { $in: [].concat(from) } },
    { $set: set, $push: { history } },
    { returnDocument: "after", runValidators: true }
  );
  if (!updated) throw fail(409, "The review changed in the meantime; reload it.");
  return updated;
};

// =====================================
// LIST ?status= &period= &employee= &view=mine|team|finalise
// (finalise: reviews waiting for a finaliser; performance.review.finalise)
// =====================================

const listToFinalise = async (req, res) => {
  if (!canFinalise(req)) throw fail(403, "Only someone with performance.review.finalise can see this list.");
  const holders = await perfDeps.hrHolders();
  const reviews = await populateReview(PerformanceCycleReview.find({ status: "HR Review" })).sort({ periodFrom: -1, createdAt: -1 }).limit(500);
  const waiting = [];
  for (const review of reviews) {
    const state = await finalisingFor(review, holders);
    if (state.needsFinaliser && !isOwn(req, review)) waiting.push({ ...shown(req, review), finalising: state });
  }
  res.json({ count: waiting.length, criteria: CRITERIA, reviews: waiting });
};

export const listReviews = wrap(async (req, res) => {
  if (req.query?.view === "finalise") return listToFinalise(req, res);
  const status = oneOf(req.query?.status, REVIEW_STATUSES, { label: "Status" });
  const employee = objectId(req.query?.employee, { label: "Employee" });
  const period = text(req.query?.period, { label: "Period", max: 7 });
  const { employeeIds } = await perfScope(req);

  const filter = {};
  if (employeeIds !== null) filter.employee = { $in: employeeIds };
  if (employee) {
    if (!inScope(employeeIds, employee)) throw fail(403, "You can see only your own reviews and your team's.");
    filter.employee = employee;
  }
  if (req.query?.view === "mine") filter.employee = req.employee?._id ?? null;
  else if (req.query?.view === "team" && req.employee) {
    filter.employee = { $in: (employeeIds || (await getSubordinateIds(req.employee._id, { includeInactive: true }))).filter((id) => !sameId(id, req.employee)) };
  }
  if (status) filter.status = status;
  if (period) filter.periodKey = period;

  const reviews = await populateReview(PerformanceCycleReview.find(filter)).sort({ periodFrom: -1, createdAt: -1 }).limit(500);
  res.json({ count: reviews.length, criteria: CRITERIA, reviews: reviews.map((review) => shown(req, review)) });
});

// =====================================
// ONE REVIEW, with the goals set in the previous period's review
// =====================================

export const getReview = wrap(async (req, res) => {
  const review = await loadVisible(req);
  await review.populate([{ path: "employee", ...person }, { path: "managerEvaluation.by", select: "name" }, { path: "hrReview.by", select: "name" }, { path: "history.by", select: "name" }]);
  const previous = await PerformanceCycleReview.findOne({ employee: review.employee._id, periodKey: previousPeriodKey(review.periodKey), status: "Completed" })
    .select("periodKey goals finalRating improvementPlan")
    .lean();
  // What the records say for the period, beside the ratings ("No data" = null).
  const subject = await Employee.findById(review.employee._id).select("company locationId joiningDate employment.lastWorkingDate").lean();
  const facts = subject ? await loadPerformanceFacts(subject, { from: review.periodFrom, to: review.periodTo }) : null;
  // Waiting for a finaliser (no other HR user can complete it)?
  const finalising = review.status === "HR Review" ? await finalisingFor(review) : null;
  res.json({ criteria: CRITERIA, review: shown(req, review), previous, facts, finalising });
});

// =====================================
// OPEN a review for one employee (POST /performance/reviews
// { employeeId, periodKey }) or for everyone in scope without one
// (POST /performance/reviews/bulk { periodKey }).
// =====================================

const openFor = async (req, target, periodKey) => {
  if (sameId(target, req.employee)) throw fail(403, "You can't open your own review.");
  if (!ACTIVE.includes(target.employmentStatus)) throw fail(400, "Reviews are opened only for active or probation employees.");
  const period = assertPeriod(periodKey, { cycle: await cycleFor(target), today: todayStr() });
  try {
    return await PerformanceCycleReview.create({
      employee: target._id,
      company: target.company || null,
      cycle: period.cycle,
      periodKey: period.key,
      periodFrom: period.from,
      periodTo: period.to,
      status: "Self Assessment",
      openedBy: req.user._id,
      history: [entry(req, "opened", null, "Self Assessment")],
    });
  } catch (error) {
    if (error.code === 11000) throw fail(409, "A review for this period already exists.");
    throw error;
  }
};

export const openReview = wrap(async (req, res) => {
  const employeeId = objectId(req.body?.employeeId, { label: "Employee", required: true });
  const periodKey = text(req.body?.periodKey, { label: "Period", max: 7, required: true });
  const target = await Employee.findById(employeeId).select("employmentStatus company manager").lean();
  if (!target) throw fail(404, "Employee not found.");
  if (!isHr(req) && !(await inTeam(req, target._id))) throw fail(403, "You can open reviews only for people in your team.");

  const review = await openFor(req, target, periodKey);
  await notifyPerformanceEvent("opened", review, { actorUser: req.user });
  res.status(201).json({ message: "Review opened. The employee can now assess themselves.", review });
});

export const openReviewsInBulk = wrap(async (req, res) => {
  const periodKey = text(req.body?.periodKey, { label: "Period", max: 7, required: true });
  const filter = { employmentStatus: { $in: ACTIVE } };
  if (!isHr(req)) {
    if (!req.employee) throw fail(403, "Employee profile not found.");
    filter._id = { $in: await getSubordinateIds(req.employee._id) };
  }
  const people = await Employee.find(filter).select("employmentStatus company manager").limit(2000).lean();
  const existing = new Set(
    (await PerformanceCycleReview.find({ periodKey, employee: { $in: people.map((p) => p._id) }, status: { $ne: "Cancelled" } }).select("employee").lean()).map((r) => String(r.employee))
  );

  let opened = 0;
  const skipped = [];
  for (const target of people) {
    if (sameId(target, req.employee) || existing.has(String(target._id))) continue;
    try {
      const review = await openFor(req, target, periodKey);
      opened += 1;
      await notifyPerformanceEvent("opened", review, { actorUser: req.user });
    } catch (error) {
      if ((error.statusCode ?? error.status) >= 500 || !(error.statusCode ?? error.status)) throw error;
      skipped.push({ employee: target._id, reason: error.message });
    }
  }
  res.status(201).json({ message: `${opened} review(s) opened.`, opened, skipped });
});

// =====================================
// SELF-ASSESSMENT: PATCH /:id/self { ratings, achievements, challenges,
// goalNotes: [{ goal, title, note }], submit }
// =====================================

export const saveSelfAssessment = wrap(async (req, res) => {
  const review = await loadVisible(req);
  assertCanSelfAssess({ review, employee: req.employee });
  const submit = bool(req.body?.submit, { label: "Submit" }) === true;
  const ratings = ratingsFrom(req.body?.ratings, review.selfAssessment.ratings, submit);
  const achievements = text(req.body?.achievements, { label: "Achievements", max: 3000 }) ?? review.selfAssessment.achievements;
  const challenges = text(req.body?.challenges, { label: "Challenges", max: 3000 }) ?? review.selfAssessment.challenges;
  let goalNotes = review.selfAssessment.goalNotes;
  if (req.body?.goalNotes !== undefined) {
    if (!Array.isArray(req.body.goalNotes) || req.body.goalNotes.length > 20) throw fail(400, "Goal notes must be a list.");
    goalNotes = req.body.goalNotes.map((item) => ({
      goal: item?.goal ? objectId(item.goal, { label: "Goal" }) : null,
      title: text(item?.title, { label: "Goal", max: 200 }) || "",
      note: text(item?.note, { label: "Goal note", max: 1000 }) || "",
    }));
  }

  const now = new Date();
  const set = {
    "selfAssessment.ratings": ratings,
    "selfAssessment.achievements": achievements,
    "selfAssessment.challenges": challenges,
    "selfAssessment.goalNotes": goalNotes,
    "selfAssessment.savedAt": now,
  };
  if (submit) Object.assign(set, { "selfAssessment.submittedAt": now, status: "Manager Evaluation" });

  const updated = await transition(review, "Self Assessment", set, entry(req, submit ? "self_submitted" : "self_saved", "Self Assessment", submit ? "Manager Evaluation" : "Self Assessment"));
  if (submit) await notifyPerformanceEvent("self_submitted", updated, { actorUser: req.user });
  res.json({ message: submit ? "Self-assessment submitted." : "Self-assessment saved.", review: shown(req, updated) });
});

// =====================================
// EVALUATION: PATCH /:id/evaluation { ratings, overallRating, comments,
// strengths, improvementAreas, goals, improvementPlan, skipSelf,
// skipNote, submit }
// The evaluator: someone with team scope over the employee, or HR.
// =====================================

export const saveEvaluation = wrap(async (req, res) => {
  const review = await loadVisible(req);
  const { viaFallback } = assertCanEvaluate({
    review,
    employee: req.employee,
    canEvaluate: has(req, "performance.team.submit"),
    inTeam: await inTeam(req, review.employee),
    isHr: isHr(req),
  });
  const submit = bool(req.body?.submit, { label: "Submit" }) === true;
  const from = review.status;

  // Going ahead without a self-assessment needs saying so, with a reason.
  let skip = null;
  if (from === "Self Assessment") {
    if (bool(req.body?.skipSelf, { label: "Skip self-assessment" }) !== true) {
      throw fail(409, "The employee hasn't submitted the self-assessment. To evaluate without it, say so with a reason.");
    }
    skip = text(req.body?.skipNote, { label: "Reason", min: 5, max: 1000, required: true });
  }

  const ratings = ratingsFrom(req.body?.ratings, review.managerEvaluation.ratings, submit);
  const overallRating =
    req.body?.overallRating === undefined
      ? overallRatingOf(review.managerEvaluation.overallRating, { required: submit })
      : overallRatingOf(req.body.overallRating, { required: submit });
  const goals = normaliseGoals(req.body?.goals);
  const plan = normalisePlan(req.body?.improvementPlan);
  const now = new Date();

  const set = {
    "managerEvaluation.ratings": ratings,
    "managerEvaluation.averageRating": averageRating(ratings),
    "managerEvaluation.overallRating": overallRating,
    "managerEvaluation.comments": text(req.body?.comments, { label: "Comments", max: 3000 }) ?? review.managerEvaluation.comments,
    "managerEvaluation.strengths": text(req.body?.strengths, { label: "Strengths", max: 2000 }) ?? review.managerEvaluation.strengths,
    "managerEvaluation.improvementAreas": text(req.body?.improvementAreas, { label: "Improvement areas", max: 2000 }) ?? review.managerEvaluation.improvementAreas,
    "managerEvaluation.by": req.user._id,
    "managerEvaluation.byEmployee": req.employee?._id || null,
    "managerEvaluation.viaFallback": viaFallback,
    "managerEvaluation.savedAt": now,
  };
  if (goals !== undefined) set.goals = goals.map((goal) => ({ ...goal, setBy: req.user._id, updatedAt: now }));
  if (plan !== undefined) set.improvementPlan = { ...plan, setBy: req.user._id, updatedAt: now };
  if (skip) Object.assign(set, { "selfAssessment.skipped": true, "selfAssessment.skippedNote": skip });

  const to = submit ? "HR Review" : "Manager Evaluation";
  if (submit) set["managerEvaluation.submittedAt"] = now;
  set.status = to;

  const history = [];
  if (skip) history.push(entry(req, "self_skipped", from, "Manager Evaluation", { note: skip, viaFallback }));
  history.push(entry(req, submit ? "evaluated" : "evaluation_saved", "Manager Evaluation", to, { viaFallback }));

  const updated = await PerformanceCycleReview.findOneAndUpdate(
    { _id: review._id, status: from },
    { $set: set, $push: { history: { $each: history } } },
    { returnDocument: "after", runValidators: true }
  );
  if (!updated) throw fail(409, "The review changed in the meantime; reload it.");
  if (submit) {
    // When no other HR user can complete it, finalisers are told too.
    const state = await finalisingFor(updated);
    const finaliserUserIds = state.needsFinaliser ? await perfDeps.finaliserHolders() : [];
    await notifyPerformanceEvent("evaluated", updated, { actorUser: req.user, finaliserUserIds });
  }
  res.json({ message: submit ? "Evaluation submitted for HR review." : "Evaluation saved.", review: shown(req, updated) });
});

// =====================================
// HR REVIEW: PATCH /:id/hr { decision: complete | return, finalRating,
// comments } (returning needs comments)
// =====================================

export const hrReview = wrap(async (req, res) => {
  const review = await loadVisible(req);
  const { otherHrAvailable } = await finalisingFor(review);
  const { viaFinaliser } = assertCanHrReview({ review, user: req.user, employee: req.employee, isHr: isHr(req), canFinalise: canFinalise(req), otherHrAvailable });
  const decision = oneOf(req.body?.decision, ["complete", "return"], { label: "Decision", required: true });
  const comments = text(req.body?.comments, { label: "Comments", max: 3000 }) || "";
  if (decision === "return" && !comments) throw fail(400, "Say what the evaluator should change.");
  const finalRating = overallRatingOf(req.body?.finalRating, { label: "Final rating" }) ?? review.managerEvaluation.overallRating;
  const to = decision === "complete" ? "Completed" : "Manager Evaluation";

  const set = {
    status: to,
    "hrReview.decision": decision === "complete" ? "completed" : "returned",
    "hrReview.comments": comments,
    "hrReview.by": req.user._id,
    "hrReview.at": new Date(),
    "hrReview.viaFinaliser": viaFinaliser,
  };
  if (decision === "complete") set.finalRating = finalRating;
  else set["managerEvaluation.submittedAt"] = null;

  const updated = await transition(review, "HR Review", set, entry(req, decision === "complete" ? "completed" : "returned", "HR Review", to, { note: comments, viaFinaliser }));
  await notifyPerformanceEvent(decision === "complete" ? "completed" : "returned", updated, { actorUser: req.user, note: comments });
  res.json({ message: decision === "complete" ? "Review completed." : "Evaluation returned to the evaluator.", review: shown(req, updated) });
});

// =====================================
// CANCEL an open review (with a reason)
// =====================================

export const cancelReview = wrap(async (req, res) => {
  const review = await loadVisible(req);
  const reason = text(req.body?.reason, { label: "Reason", min: 5, max: 1000, required: true });
  assertCanCancel({ review, employee: req.employee, canManage: isHr(req) || (has(req, "performance.team.submit") && (await inTeam(req, review.employee))) });
  const updated = await transition(review, OPEN_STATUSES, { status: "Cancelled", cancelReason: reason }, entry(req, "cancelled", review.status, "Cancelled", { note: reason }));
  await notifyPerformanceEvent("cancelled", updated, { actorUser: req.user, note: reason });
  res.json({ message: "Review cancelled.", review: shown(req, updated) });
});

// =====================================
// IMPROVEMENT PLAN after completion: PATCH /:id/plan { status, note }
// (the evaluator's side: team or HR, never one's own)
// =====================================

export const updatePlan = wrap(async (req, res) => {
  const review = await loadVisible(req);
  if (isOwn(req, review)) throw fail(403, "You can't review, approve or rate your own record.");
  if (!(isHr(req) || (has(req, "performance.team.submit") && (await inTeam(req, review.employee))))) throw fail(403, "You can't change this plan.");
  if (!review.improvementPlan?.required) throw fail(400, "This review has no improvement plan.");
  const status = oneOf(req.body?.status, ["Active", "Completed", "Cancelled"], { label: "Plan status", required: true });
  const note = text(req.body?.note, { label: "Note", max: 1000 }) || "";
  review.improvementPlan.status = status;
  review.improvementPlan.updatedAt = new Date();
  review.history.push(entry(req, "plan_updated", review.status, review.status, { note: `${status}${note ? `: ${note}` : ""}` }));
  await review.save();
  res.json({ message: "Plan updated.", review: shown(req, review) });
});

// =====================================
// REPORT for a period: GET /performance/report ?period= &department=
// &format=csv (team or organisation)
// =====================================

export const performanceReport = wrap(async (req, res) => {
  const report = await buildPerformanceReport(req.query, { permissions: req.permissions, employee: req.employee });
  if (req.query?.format === "csv") return sendCsv(res, `performance-${report.period}.csv`, performanceReportCsv(report));
  res.json({ criteria: CRITERIA, ...report });
});