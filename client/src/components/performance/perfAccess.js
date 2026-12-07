// What the user can do with performance reviews, from their permissions
// (server: routes/index.js and performance/services/performanceRules.js).
// The server checks every action again.

export const OPEN_STATUSES = ["Self Assessment", "Manager Evaluation", "HR Review"];
export const STAGES = ["Self Assessment", "Manager Evaluation", "HR Review", "Completed"];

export const STATUS_TONE = {
  "Not opened": "bg-slate-100 text-slate-600",
  "Self Assessment": "bg-sky-100 text-sky-700",
  "Manager Evaluation": "bg-amber-100 text-amber-700",
  "HR Review": "bg-violet-100 text-violet-700",
  Completed: "bg-emerald-100 text-emerald-700",
  Cancelled: "bg-rose-100 text-rose-700",
};

export const HISTORY_LABELS = {
  opened: "Review opened",
  self_saved: "Self-assessment saved",
  self_submitted: "Self-assessment submitted",
  self_skipped: "Evaluated without a self-assessment",
  evaluation_saved: "Evaluation saved",
  evaluated: "Evaluation submitted",
  completed: "Completed by HR",
  completed_finaliser: "Completed by a finaliser",
  returned: "Returned to the evaluator",
  cancelled: "Cancelled",
  plan_updated: "Improvement plan updated",
};

export const perfPermissions = (user) => {
  const codes = new Set(user?.permissions || []);
  const hasProfile = user?.hasEmployeeProfile !== false;
  const isHr = codes.has("performance.hr.manage");
  return {
    canReadOwn: codes.has("performance.own.read") && hasProfile,
    canSelfAssess: codes.has("performance.self.submit") && hasProfile,
    canReadTeam: codes.has("performance.team.read"),
    canEvaluate: codes.has("performance.team.submit") || isHr,
    isHr,
    // performance.review.finalise: completes reviews no other HR user can.
    canFinalise: codes.has("performance.review.finalise"),
    canReport: codes.has("performance.team.read") || isHr,
    userId: String(user?.id || user?._id || ""),
  };
};

const idOf = (value) => String(value?._id || value || "");

export const isOwnReview = (review, perms) => idOf(review?.employee?.user) === perms.userId;

// What the viewer may do with one review.
//   finalising: { needsFinaliser } from GET /performance/reviews/:id, or the
//   "To finalise" list (null when not known).
export const reviewActions = (review, perms, finalising = review?.finalising || null) => {
  const own = isOwnReview(review, perms);
  const status = review?.status;
  return {
    own,
    selfAssess: own && perms.canSelfAssess && status === "Self Assessment",
    evaluate: !own && perms.canEvaluate && ["Self Assessment", "Manager Evaluation"].includes(status),
    hrReview:
      !own &&
      status === "HR Review" &&
      idOf(review?.managerEvaluation?.by) !== perms.userId &&
      (perms.isHr || (perms.canFinalise && finalising?.needsFinaliser === true)),
    cancel: !own && perms.canEvaluate && OPEN_STATUSES.includes(status),
    plan: !own && perms.canEvaluate && review?.improvementPlan?.required === true,
  };
};

export const employeeName = (employee) =>
  [employee?.personal?.firstName, employee?.personal?.lastName].filter(Boolean).join(" ") || employee?.user?.name || employee?.employeeId || "Employee";

export const orNoData = (value, suffix = "") => (value === null || value === undefined ? "No data" : `${value}${suffix}`);

// Recent periods to pick from (newest first).
export const recentPeriods = (cycle, count = 6, today = new Date()) => {
  const year = today.getFullYear();
  const month = today.getMonth(); // 0-based
  const out = [];
  if (cycle === "quarterly") {
    let q = Math.floor(month / 3);
    let y = year;
    for (let i = 0; i < count; i += 1) {
      out.push(`${y}-Q${q + 1}`);
      q -= 1;
      if (q < 0) {
        q = 3;
        y -= 1;
      }
    }
    return out;
  }
  for (let i = 0; i < count; i += 1) {
    const d = new Date(year, month - i, 1);
    out.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`);
  }
  return out;
};

// [{ criterion, rating, comment }] -> { key: { rating, comment } }
export const ratingsToMap = (list = []) => Object.fromEntries(list.map((r) => [r.criterion, { rating: r.rating, comment: r.comment || "" }]));

// { key: { rating, comment } } -> [{ criterion, rating, comment }] (rated only)
export const mapToRatings = (map = {}) =>
  Object.entries(map)
    .filter(([, value]) => value?.rating)
    .map(([criterion, value]) => ({ criterion, rating: value.rating, comment: value.comment || "" }));
