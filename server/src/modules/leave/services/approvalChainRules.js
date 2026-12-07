// Leave approval chain. Pure: no database access.
//
// HR may configure levels a leave request passes through, in order
// (LeavePolicySetting.approvalChain). Each level is one of:
//   reporting_manager   the applicant's manager (or anyone above them)
//   functional_manager  the applicant's functional manager; skipped when
//                       they have none
//   hr                  anyone with organisation-wide leave scope
//   role                any user holding a named Role
// HR (organisation-wide scope) may also decide any level, as the fallback
// when its approver is away or missing, except that an HR applicant with
// a manager is approved through that manager, as without a chain.
//
// No levels (the default) keeps the one-step review: the manager chain,
// or HR when there is none. A request keeps the chain it was created
// with (LeaveRequest.approvalStages), so changing the settings never
// moves requests already submitted.

export const LEVEL_KINDS = ["reporting_manager", "functional_manager", "hr", "role"];
export const LEVEL_LABELS = {
  reporting_manager: "Reporting manager",
  functional_manager: "Functional manager",
  hr: "HR",
  role: "Role",
};
export const MAX_LEVELS = 5;

const isId = (value) => typeof value === "string" && /^[a-f0-9]{24}$/i.test(value);
const idOf = (value) => (value ? String(value._id || value) : "");

// Settings input -> { errors, values }. input: [{ kind, role? }].
//   roles: Map(roleId -> role name) of the roles that exist
export const normaliseApprovalChain = (input, roles = new Map()) => {
  const errors = {};
  if (!Array.isArray(input)) return { errors: { approvalChain: "Send the list of approval levels." }, values: null };
  if (input.length > MAX_LEVELS) errors.approvalChain = `At most ${MAX_LEVELS} levels.`;

  const seen = new Set();
  const values = [];
  input.slice(0, MAX_LEVELS).forEach((raw = {}, index) => {
    const path = `approvalChain.${index}`;
    const kind = typeof raw.kind === "string" ? raw.kind : "";
    if (!LEVEL_KINDS.includes(kind)) {
      errors[path] = "Choose who approves at this level.";
      return;
    }
    let role = null;
    if (kind === "role") {
      role = idOf(raw.role);
      if (!isId(role) || !roles.has(role)) {
        errors[path] = "Choose a role.";
        return;
      }
    }
    const key = kind === "role" ? `role:${role}` : kind;
    if (seen.has(key)) {
      errors[path] = "This approver is already a level.";
      return;
    }
    seen.add(key);
    values.push({ kind, role, label: kind === "role" ? roles.get(role) : LEVEL_LABELS[kind] });
  });
  return { errors, values };
};

// --------------------------------------------------
// Stages of one request
// --------------------------------------------------

const forbid = (message) => Object.assign(new Error(message), { statusCode: 403 });

// The stages a new request gets from the chain. A functional-manager
// level is skipped when the applicant has none. All skipped (or no
// chain): [], i.e. the one-step review.
export const buildStages = (chain = [], { hasFunctionalManager = false } = {}) => {
  const stages = chain.map((level) => ({
    kind: level.kind,
    role: level.role || null,
    label: level.label || LEVEL_LABELS[level.kind],
    status: level.kind === "functional_manager" && !hasFunctionalManager ? "Skipped" : "Pending",
  }));
  return stages.some((stage) => stage.status === "Pending") ? stages : [];
};

// Index of the stage waiting for a decision, or -1.
export const currentStageIndex = (stages = []) => stages.findIndex((stage) => stage.status === "Pending");

// Whether the reviewer may decide the current stage. Returns "approver"
// or "hr_fallback"; throws 403. Pure.
//   stage      the current stage
//   reviewer   { employeeId, isHr (organisation-wide scope), roleIds,
//                subordinateIds (their direct and indirect reports) }
//   applicant  { employeeId, functionalManagerId, isHr, hasManager }
export const assertCanDecideStage = ({ stage, reviewer, applicant }) => {
  if (reviewer.employeeId && String(reviewer.employeeId) === String(applicant.employeeId)) {
    throw forbid("You can't approve or reject your own leave.");
  }
  const reports = (reviewer.subordinateIds || []).map(String);
  const isApprover =
    (stage.kind === "reporting_manager" && reports.includes(String(applicant.employeeId))) ||
    (stage.kind === "functional_manager" &&
      Boolean(reviewer.employeeId) &&
      String(reviewer.employeeId) === String(applicant.functionalManagerId || "")) ||
    (stage.kind === "hr" && reviewer.isHr) ||
    (stage.kind === "role" && (reviewer.roleIds || []).map(String).includes(String(stage.role)));
  if (isApprover) return "approver";

  // HR steps in for any level, except an HR colleague's manager level.
  const hrColleagueManagerLevel = applicant.isHr && applicant.hasManager && stage.kind === "reporting_manager";
  if (reviewer.isHr && !hrColleagueManagerLevel) return "hr_fallback";

  throw forbid(
    hrColleagueManagerLevel && reviewer.isHr
      ? "An HR user's leave is approved by their manager."
      : `This request is waiting for ${stage.label || LEVEL_LABELS[stage.kind]}.`
  );
};

// Records a decision on the current stage. Pure.
// Returns { stages, outcome, next } where outcome is "Approved" (the last
// stage approved), "Rejected" (any stage rejected) or null (waiting for
// the next stage, index `next`).
export const decideStage = (stages, { status, userId, note = "", at = new Date(), viaFallback = false }) => {
  const index = currentStageIndex(stages);
  if (index < 0) throw Object.assign(new Error("This request has no stage waiting for a decision."), { statusCode: 409 });
  const updated = stages.map((stage, i) =>
    i === index ? { ...stage, status, decidedBy: userId, decidedAt: at, note, viaFallback } : { ...stage }
  );
  if (status === "Rejected") return { stages: updated, outcome: "Rejected", next: -1 };
  const next = currentStageIndex(updated);
  return { stages: updated, outcome: next < 0 ? "Approved" : null, next };
};

// The chain as the settings page shows it: [] means the default.
export const describeChain = (chain = []) =>
  chain.length ? chain.map((level) => level.label || LEVEL_LABELS[level.kind]).join(" → ") : "Reporting manager (HR when there is none)";
