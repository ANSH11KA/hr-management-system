// Performance review cycle rules. Pure: no database.
//
// A review covers one period of the company's cycle (monthly "YYYY-MM" or
// quarterly "YYYY-Qn"; Company.performanceCycle, default monthly):
//   Self Assessment -> (employee submits, or the evaluator records that it
//   wasn't done) Manager Evaluation -> (evaluator submits) HR Review ->
//   (HR completes) Completed, or (HR returns) Manager Evaluation.
//   An open review can be cancelled with a reason.
//
// Criteria are rated 1-5. The average of the rated criteria is shown; the
// evaluator sets the overall rating, HR may set the final one.
//
// Nobody evaluates or reviews their own record: the employee only
// assesses themselves; the evaluator is someone with team scope over them
// (or HR when nobody can), never the employee; HR's review is by someone
// other than the employee and the evaluator.

import { addDays, monthBounds } from "../../../shared/utils/rules.js";

export const CRITERIA = Object.freeze([
  { key: "taskCompletion", label: "Task completion" },
  { key: "quality", label: "Quality" },
  { key: "productivity", label: "Productivity" },
  { key: "punctuality", label: "Punctuality" },
  { key: "teamwork", label: "Teamwork" },
  { key: "communication", label: "Communication" },
  { key: "responsibility", label: "Responsibility" },
  { key: "goalAchievement", label: "Goal achievement" },
]);
export const CRITERION_KEYS = Object.freeze(CRITERIA.map((c) => c.key));
export const CYCLES = Object.freeze(["monthly", "quarterly"]);
export const REVIEW_STATUSES = Object.freeze(["Self Assessment", "Manager Evaluation", "HR Review", "Completed", "Cancelled"]);
export const OPEN_STATUSES = Object.freeze(["Self Assessment", "Manager Evaluation", "HR Review"]);
export const GOAL_STATUSES = Object.freeze(["Not Started", "In Progress", "Achieved", "Missed"]);
export const PLAN_STATUSES = Object.freeze(["Active", "Completed", "Cancelled"]);
export const MAX_GOALS = 10;

const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const sameId = (a, b) => a != null && b != null && String(a?._id ?? a) === String(b?._id ?? b);

// --------------------------------------------------
// Periods
// --------------------------------------------------

// { cycle, key, from, to } for "YYYY-MM" or "YYYY-Qn".
export const periodOf = (key) => {
  if (typeof key !== "string") throw fail(400, "Give the period as YYYY-MM or YYYY-Q1..Q4.");
  const month = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(key);
  if (month) {
    const { start, end } = monthBounds(key);
    return { cycle: "monthly", key, from: start, to: end };
  }
  const quarter = /^(\d{4})-Q([1-4])$/.exec(key);
  if (quarter) {
    const first = (Number(quarter[2]) - 1) * 3 + 1;
    const from = `${quarter[1]}-${String(first).padStart(2, "0")}-01`;
    const { end } = monthBounds(`${quarter[1]}-${String(first + 2).padStart(2, "0")}`);
    return { cycle: "quarterly", key, from, to: end };
  }
  throw fail(400, "Give the period as YYYY-MM or YYYY-Q1..Q4.");
};

// The period key of the cycle containing `date` ("YYYY-MM-DD").
export const periodKeyFor = (date, cycle = "monthly") =>
  cycle === "quarterly" ? `${date.slice(0, 4)}-Q${Math.floor((Number(date.slice(5, 7)) - 1) / 3) + 1}` : date.slice(0, 7);

// The period must match the company's cycle and may not lie in the future.
export const assertPeriod = (key, { cycle = "monthly", today }) => {
  const period = periodOf(key);
  if (period.cycle !== cycle) throw fail(400, `Your company reviews ${cycle === "monthly" ? "monthly (YYYY-MM)" : "quarterly (YYYY-Qn)"}.`);
  if (today && period.from > today) throw fail(400, "A review can't be opened for a future period.");
  return period;
};

export const previousPeriodKey = (key) => {
  const period = periodOf(key);
  return periodKeyFor(addDays(period.from, -1), period.cycle);
};

// --------------------------------------------------
// Ratings
// --------------------------------------------------

// input: { criterionKey: { rating, comment } } or [{ criterion, rating,
// comment }]. requireAll: every criterion rated (submitting an evaluation).
// Returns [{ criterion, rating, comment }] in CRITERIA order.
export const normaliseRatings = (input, { requireAll = false } = {}) => {
  if (input === undefined || input === null) {
    if (requireAll) throw fail(400, "Rate every criterion.");
    return [];
  }
  const entries = Array.isArray(input) ? input.map((item) => [item?.criterion, item]) : typeof input === "object" ? Object.entries(input) : null;
  if (!entries) throw fail(400, "Ratings must be a list or an object by criterion.");
  const byKey = new Map();
  for (const [criterion, value] of entries) {
    if (!CRITERION_KEYS.includes(criterion)) throw fail(400, `Unknown criterion: ${criterion}.`);
    const rating = Number(value?.rating);
    if (value?.rating === undefined || value?.rating === null || value?.rating === "") continue;
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) throw fail(400, "Each rating is a whole number from 1 to 5.");
    const comment = value?.comment === undefined || value?.comment === null ? "" : String(value.comment).trim();
    if (comment.length > 500) throw fail(400, "A rating comment can have at most 500 characters.");
    byKey.set(criterion, { criterion, rating, comment });
  }
  if (requireAll) {
    const missing = CRITERIA.filter((c) => !byKey.has(c.key)).map((c) => c.label);
    if (missing.length) throw fail(400, `Rate every criterion: ${missing.join(", ")} missing.`);
  }
  return CRITERION_KEYS.filter((key) => byKey.has(key)).map((key) => byKey.get(key));
};

// Average of the rated criteria, one decimal; null when none is rated.
export const averageRating = (ratings = []) =>
  ratings.length ? Math.round((ratings.reduce((sum, r) => sum + r.rating, 0) / ratings.length) * 10) / 10 : null;

export const overallRatingOf = (value, { required = false, label = "Overall rating" } = {}) => {
  if (value === undefined || value === null || value === "") {
    if (required) throw fail(400, `${label} is required (1 to 5).`);
    return null;
  }
  const rating = Number(value);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) throw fail(400, `${label} must be a whole number from 1 to 5.`);
  return rating;
};

// --------------------------------------------------
// Goals and improvement plan
// --------------------------------------------------

const isDate = (value) => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
const textOf = (value, max, label) => {
  if (value === undefined || value === null) return "";
  if (typeof value !== "string") throw fail(400, `${label} must be text.`);
  const out = value.trim();
  if (out.length > max) throw fail(400, `${label} can have at most ${max} characters.`);
  return out;
};

// [{ _id?, title, description, targetDate, status }] -> goals (kept ids
// keep their history).
export const normaliseGoals = (input) => {
  if (input === undefined) return undefined;
  if (!Array.isArray(input)) throw fail(400, "Goals must be a list.");
  if (input.length > MAX_GOALS) throw fail(400, `At most ${MAX_GOALS} goals.`);
  return input.map((goal) => {
    const title = textOf(goal?.title, 200, "Goal title");
    if (!title) throw fail(400, "Each goal needs a title.");
    const status = goal?.status || "Not Started";
    if (!GOAL_STATUSES.includes(status)) throw fail(400, "Goal status must be Not Started, In Progress, Achieved or Missed.");
    if (goal?.targetDate && !isDate(goal.targetDate)) throw fail(400, "Goal target date must be YYYY-MM-DD.");
    return {
      ...(goal?._id ? { _id: goal._id } : {}),
      title,
      description: textOf(goal?.description, 1000, "Goal description"),
      targetDate: goal?.targetDate || null,
      status,
    };
  });
};

export const normalisePlan = (input) => {
  if (input === undefined) return undefined;
  if (input === null || input.required === false) return { required: false, areas: "", actions: "", startDate: null, endDate: null, status: "Cancelled" };
  const areas = textOf(input.areas, 2000, "Improvement areas");
  const actions = textOf(input.actions, 2000, "Improvement actions");
  if (!areas || !actions) throw fail(400, "An improvement plan needs the areas and the actions.");
  for (const key of ["startDate", "endDate"]) if (input[key] && !isDate(input[key])) throw fail(400, "Plan dates must be YYYY-MM-DD.");
  if (input.startDate && input.endDate && input.endDate < input.startDate) throw fail(400, "The plan can't end before it starts.");
  const status = input.status || "Active";
  if (!PLAN_STATUSES.includes(status)) throw fail(400, "Plan status must be Active, Completed or Cancelled.");
  return { required: true, areas, actions, startDate: input.startDate || null, endDate: input.endDate || null, status };
};

// --------------------------------------------------
// Who may act
// --------------------------------------------------

// The employee's own self-assessment.
export const assertCanSelfAssess = ({ review, employee }) => {
  if (!sameId(review.employee, employee)) throw fail(404, "Review not found.");
  if (review.status !== "Self Assessment") throw fail(409, "The self-assessment is closed for this review.");
};

// The evaluator: team scope over the employee (level team or org with
// the right permission), or HR as a fallback. Returns { viaFallback }.
//   canEvaluate: has performance.team.submit; isHr: performance.hr.manage
//   inTeam: the employee is in the user's team (direct or indirect)
export const assertCanEvaluate = ({ review, employee, canEvaluate, inTeam, isHr }) => {
  if (sameId(review.employee, employee)) throw fail(403, "You can't review, approve or rate your own record.");
  if (!["Self Assessment", "Manager Evaluation"].includes(review.status)) throw fail(409, "This review isn't waiting for the manager's evaluation.");
  if (canEvaluate && inTeam) return { viaFallback: false };
  if (isHr) return { viaFallback: true };
  throw fail(403, "You can evaluate only people in your team.");
};

// Who can do HR's review of one review. Pure.
//   hrHolderIds: active users with performance.hr.manage (user ids)
//   employeeUserId: the reviewed employee's user
// An HR user other than the evaluator and the employee can; when there is
// none, the review waits for a finaliser (performance.review.finalise,
// granted to named people only), who must also be neither.
export const FINALISER_NEEDED_MESSAGE =
  "No HR user other than the evaluator can complete this review. It is waiting for someone with the performance.review.finalise permission (granted with grantPermission.js), who isn't the evaluator.";

export const finaliseState = ({ review, hrHolderIds = [], employeeUserId = null }) => {
  if (review.status !== "HR Review") return { otherHrAvailable: true, needsFinaliser: false, message: "" };
  const otherHr = hrHolderIds.some((id) => !sameId(id, review.managerEvaluation?.by) && !sameId(id, employeeUserId));
  return { otherHrAvailable: otherHr, needsFinaliser: !otherHr, message: otherHr ? "" : FINALISER_NEEDED_MESSAGE };
};

// HR's review: not the employee, not whoever evaluated. A finaliser may
// complete (or return) it only when no other HR user can.
// Returns { viaFinaliser }.
export const assertCanHrReview = ({ review, user, employee, isHr, canFinalise = false, otherHrAvailable = true }) => {
  if (!isHr && !canFinalise) throw fail(403, "Only HR completes a review.");
  if (sameId(review.employee, employee)) throw fail(403, "You can't review, approve or rate your own record.");
  if (review.status !== "HR Review") throw fail(409, "This review isn't waiting for HR.");
  const isEvaluator = sameId(review.managerEvaluation?.by, user);
  if (isEvaluator) {
    throw fail(403, otherHrAvailable ? "Someone other than the evaluator must do the HR review." : FINALISER_NEEDED_MESSAGE);
  }
  if (isHr) return { viaFinaliser: false };
  if (otherHrAvailable) throw fail(403, "Another HR user can complete this review. Finalising is only for reviews no other HR user can complete.");
  return { viaFinaliser: true };
};

export const assertCanCancel = ({ review, employee, canManage }) => {
  if (!canManage) throw fail(403, "You can't cancel this review.");
  if (sameId(review.employee, employee)) throw fail(403, "You can't cancel your own review.");
  if (!OPEN_STATUSES.includes(review.status)) throw fail(409, "Only an open review can be cancelled.");
};

// --------------------------------------------------
// What the viewer sees
// --------------------------------------------------

// The employee sees the evaluation and HR's review only once completed;
// reviewers see everything.
// The history keeps its steps, without the reviewers' notes.
const OWN_ACTIONS = ["opened", "self_saved", "self_submitted"];
export const viewFor = (review, { isEmployee }) => {
  if (!isEmployee || review.status === "Completed") return review;
  const { managerEvaluation, hrReview, finalRating, history = [], ...rest } = review;
  return {
    ...rest,
    managerEvaluation: managerEvaluation?.submittedAt ? { submittedAt: managerEvaluation.submittedAt, hidden: true } : null,
    hrReview: null,
    finalRating: null,
    history: history.map((entry) => (OWN_ACTIONS.includes(entry.action) ? entry : { ...entry, note: "" })),
  };
};
