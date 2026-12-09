// Who may create, see and manage task assignments. Pure: no database.
//
// Scope (employees/services/teamScope.js):
//   task_assignment.org.read  - every employee's tasks
//   task_assignment.team.read - own tasks and the reporting tree's
//   otherwise                 - own tasks, and tasks the user helps on
//
// Assigning: an empty assignee (or the user's own profile) is a
// self-assigned task. Assigning to someone else needs that person in the
// assigner's scope: org anyone, team a report, own nobody.

import { assertNotOwnRecord, inScope, sameId } from "../../employees/services/teamScope.js";

export const TASK_SCOPE = Object.freeze({ org: "task_assignment.org.read", team: "task_assignment.team.read" });

export const ASSIGNABLE_STATUSES = Object.freeze(["active", "probation"]);

const fail = (status, message) => Object.assign(new Error(message), { status });

// Is the assignment for the user themself?
export const isSelfAssignment = (assignedTo, me) => assignedTo === undefined || assignedTo === null || assignedTo === "" || sameId(assignedTo, me);

// Checks an assignee that has been loaded. level: "org" | "team" | "own";
// reportIds: the assigner's reports (team level). Returns { isSelfAssigned }.
export const checkAssignee = ({ level, me, target, reportIds = [] }) => {
  if (!target || !ASSIGNABLE_STATUSES.includes(target.employmentStatus)) {
    throw fail(404, "Active employee not found");
  }

  if (sameId(target, me)) return { isSelfAssigned: true };

  if (level === "org") return { isSelfAssigned: false };
  if (level === "team" && inScope(reportIds, target._id)) return { isSelfAssigned: false };
  if (level === "team") throw fail(403, "You can assign tasks only to your team members");
  throw fail(403, "You can assign tasks only to yourself");
};

export const TASK_STATUSES = Object.freeze(["Pending", "In Progress", "Completed", "On Hold"]);
export const TASK_PRIORITIES = Object.freeze(["Low", "Medium", "High", "Urgent"]);

// Which status can follow which. A completed task is locked: only its
// assigner can reopen it (back to In Progress).
export const STATUS_FLOW = Object.freeze({
  Pending: Object.freeze(["In Progress", "On Hold", "Completed"]),
  "In Progress": Object.freeze(["On Hold", "Completed"]),
  "On Hold": Object.freeze(["In Progress", "Completed"]),
  Completed: Object.freeze([]),
});

export const COMPLETED_LOCKED = "A completed task can't be changed. The person who assigned it can reopen it.";

// true when the status changes; throws when the change isn't allowed.
export const checkStatusChange = (from, to) => {
  if (from === "Completed") throw fail(400, COMPLETED_LOCKED);
  if (from === to) return false;
  if (!STATUS_FLOW[from]?.includes(to)) throw fail(400, `A task can't go from ${from} to ${to}.`);
  return true;
};

// The assignee's or a helper's update of status and progress. Returns the
// new status and progress, whether the status changed, and completedAt.
export const planProgressUpdate = (current, { status, progress } = {}) => {
  if (current.status === "Completed") throw fail(400, COMPLETED_LOCKED);
  const to = status ?? current.status;
  const statusChanged = checkStatusChange(current.status, to);
  let nextProgress = progress ?? current.progress ?? 0;
  if (to === "Completed") nextProgress = 100;
  else if (nextProgress === 100) throw fail(400, "Set task status to Completed when progress reaches 100%");
  return { status: to, progress: nextProgress, statusChanged, completedAt: to === "Completed" ? new Date() : null };
};

// "self", "hr" (organisation scope) or "manager" (team scope).
export const assignedByKindFor = ({ isSelfAssigned, level }) => {
  if (isSelfAssigned) return "self";
  return level === "org" ? "hr" : "manager";
};

export const isAssigner = (assignment, user) => sameId(assignment.assignedBy?._id ?? assignment.assignedBy, user?._id);

// Editing title, description, priority and dates: the assigner, and only
// while the task isn't completed.
export const assertCanEdit = (assignment, user) => {
  if (assignment.status === "Completed") throw fail(400, "A completed task can't be edited. Reopen it first.");
  if (!isAssigner(assignment, user)) throw fail(403, "Only the person who assigned this task can edit it.");
};

export const assertCanReopen = (assignment, user) => {
  if (assignment.status !== "Completed") throw fail(400, "Only a completed task can be reopened.");
  if (!isAssigner(assignment, user)) throw fail(403, "Only the person who assigned this task can reopen it.");
};

// startDate and due (YYYY-MM-DD): the start can't be after the due date.
export const checkTaskDates = ({ startDate, due }) => {
  if (startDate && due && startDate > due) throw fail(400, "Start date can't be after the due date.");
};

export const MAX_TASK_ATTACHMENTS = 10;

const isHelper = (assignment, employee) =>
  Boolean(employee?._id) && (assignment.helpers || []).some((helper) => sameId(helper.employee?._id ?? helper.employee, employee._id));

// Can the user see this task? In scope, or a helper on it.
export const canSeeTask = ({ employeeIds, employee, assignment }) =>
  inScope(employeeIds, assignment.assignedTo?._id ?? assignment.assignedTo) || isHelper(assignment, employee);

export const assertCanSeeTask = (args) => {
  if (!canSeeTask(args)) throw fail(404, "Task not found");
};

// The people working on a task: the assignee, its helpers and the assigner.
export const isParticipant = ({ assignment, user, employee }) =>
  sameId(assignment.assignedTo?._id ?? assignment.assignedTo, employee?._id) || isHelper(assignment, employee) || isAssigner(assignment, user);

// Adding a file: a participant, while the task isn't completed.
export const assertCanAttach = ({ assignment, user, employee }) => {
  if (assignment.status === "Completed") throw fail(400, COMPLETED_LOCKED);
  if (!isParticipant({ assignment, user, employee })) {
    throw fail(403, "Only the assignee, a helper or the person who assigned the task can add files.");
  }
  const live = (assignment.attachments || []).filter((file) => !file.removedAt).length;
  if (live >= MAX_TASK_ATTACHMENTS) throw fail(400, `A task can have at most ${MAX_TASK_ATTACHMENTS} files.`);
};

// Removing a file: whoever uploaded it, while the task isn't completed.
export const assertCanRemoveAttachment = ({ assignment, attachment, user }) => {
  if (!attachment || attachment.removedAt) throw fail(404, "File not found");
  if (assignment.status === "Completed") throw fail(400, COMPLETED_LOCKED);
  if (!sameId(attachment.uploadedBy, user?._id)) throw fail(403, "Only the person who added a file can remove it.");
};

// Adding a helper directly (without a help request): the assigner, while
// the task is open, with the helper in their own scope (org anyone, team
// their reports). Self-assigned tasks get helpers through help requests.
export const assertCanAddHelper = ({ assignment, user, level, reportIds = [], helper }) => {
  if (assignment.status === "Completed") throw fail(400, COMPLETED_LOCKED);
  if (!isAssigner(assignment, user)) throw fail(403, "Only the person who assigned this task can add helpers.");
  if (!helper || !ASSIGNABLE_STATUSES.includes(helper.employmentStatus)) throw fail(404, "Active employee not found");
  if (sameId(helper._id, assignment.assignedTo?._id ?? assignment.assignedTo)) throw fail(400, "The assignee can't also be a helper.");
  if (isHelper(assignment, helper)) throw fail(409, "This employee is already a helper on the task.");
  if (level === "org") return;
  if (level === "team" && inScope(reportIds, helper._id)) return;
  throw fail(403, "You can add as helpers only people in your team. Others join through a help request.");
};

export const assertCanRemoveHelper = ({ assignment, user, helperId }) => {
  if (assignment.status === "Completed") throw fail(400, COMPLETED_LOCKED);
  if (!isAssigner(assignment, user)) throw fail(403, "Only the person who assigned this task can remove helpers.");
  if (!isHelper(assignment, { _id: helperId })) throw fail(404, "This employee isn't a helper on the task.");
};

// Due dates are stored as UTC midnight of the chosen day (older tasks may
// carry a time). A task is overdue when its due date, in IST, is before
// today and it isn't completed.
export const overdueCutoff = (today) => new Date(`${today}T00:00:00+05:30`);

export const isOverdue = (assignment, today) =>
  assignment.status !== "Completed" && assignment.dueDate instanceof Date && assignment.dueDate < overdueCutoff(today);

export const MAX_TASK_PAGE = 500;

// List filters (all optional, combined with the scope filter):
//   status, priority  - one of the fixed lists
//   employee          - the assignee
//   teamIds           - the assignee in this set (a manager's reporting
//                       tree, resolved by the caller from ?teamOf=)
//   overdue=true      - not completed and due before today (IST)
//   view              - mine (assigned to me), helping, assigned (by me)
export const taskListFilter = ({ query = {}, today, teamIds = null, employee = null, user = null }) => {
  const filter = {};
  const and = [];

  if (query.status !== undefined) {
    if (!TASK_STATUSES.includes(query.status)) throw fail(400, "Invalid task status filter");
    filter.status = query.status;
  }
  if (query.priority !== undefined) {
    if (!TASK_PRIORITIES.includes(query.priority)) throw fail(400, "Invalid task priority filter");
    filter.priority = query.priority;
  }
  if (query.employee !== undefined) and.push({ assignedTo: query.employee });
  if (teamIds) and.push({ assignedTo: { $in: teamIds } });

  if (query.overdue === "true") {
    if (filter.status === "Completed") throw fail(400, "A completed task is never overdue.");
    if (!filter.status) filter.status = { $ne: "Completed" };
    filter.dueDate = { $lt: overdueCutoff(today) };
  }

  if (query.view !== undefined) {
    if (query.view === "mine") and.push({ assignedTo: employee?._id ?? null });
    else if (query.view === "helping") and.push({ "helpers.employee": employee?._id ?? null });
    else if (query.view === "assigned") and.push({ assignedBy: user?._id ?? null });
    else throw fail(400, "View must be mine, helping or assigned.");
  }

  if (and.length) filter.$and = and;
  return filter;
};

// page (from 1) and limit (1..MAX_TASK_PAGE, default MAX_TASK_PAGE).
export const pageOf = (query = {}) => {
  const page = query.page === undefined ? 1 : Number(query.page);
  const limit = query.limit === undefined ? MAX_TASK_PAGE : Number(query.limit);
  if (!Number.isInteger(page) || page < 1) throw fail(400, "Page must be a whole number from 1.");
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_TASK_PAGE) throw fail(400, `Limit must be between 1 and ${MAX_TASK_PAGE}.`);
  return { page, limit, skip: (page - 1) * limit };
};

// The Mongo filter for the tasks a user can see. employeeIds from
// scopedEmployeeIds (null = everyone); helper tasks are always visible.
export const visibleTasksFilter = ({ employeeIds, employee }) => {
  if (employeeIds === null) return {};
  const or = [{ assignedTo: { $in: employeeIds } }];
  if (employee?._id) or.push({ "helpers.employee": employee._id });
  return { $or: or };
};

// Remarks on another person's work (task_assignment.review): the task must
// be in scope, and nobody reviews their own task.
export const assertCanReviewTask = ({ employeeIds, employee, assignment }) => {
  if (!inScope(employeeIds, assignment.assignedTo)) {
    throw fail(403, "You can add remarks only to tasks of your team members");
  }
  assertNotOwnRecord(employee?._id, assignment.assignedTo, "You can't add a review remark to your own task.");
};

// Deactivating (task_assignment.review): in scope; one's own task only if
// one created it.
export const assertCanDeactivateTask = ({ employeeIds, employee, user, assignment }) => {
  if (!inScope(employeeIds, assignment.assignedTo)) {
    throw fail(403, "You can deactivate tasks only for your team members");
  }
  if (sameId(employee?._id, assignment.assignedTo) && !sameId(user?._id, assignment.assignedBy)) {
    throw fail(403, "You can't deactivate a task someone else assigned to you.");
  }
};

// =====================================================
// TASK BREAKDOWN
// =====================================================

const ofId = (value) => value?._id ?? value;

// Who may add and change a task's breakdown steps:
//   "worker"   - the assignee or a helper (task_assignment.progress)
//   "reviewer" - someone who oversees the task (task_assignment.review):
//                a manager for their reporting tree, HR for anyone.
// Throws 404 when the user can't see the task, 403 when they can see it
// but may not plan it.
export const breakdownEditorRole = ({ permissions = [], employeeIds, employee, assignment }) => {
  const assignee = Boolean(employee?._id) && sameId(ofId(assignment.assignedTo), employee._id);
  if (permissions.includes("task_assignment.progress") && (assignee || isHelper(assignment, employee))) return "worker";
  if (!canSeeTask({ employeeIds, employee, assignment })) throw fail(404, "Active task assignment not found");
  if (permissions.includes("task_assignment.review") && inScope(employeeIds, ofId(assignment.assignedTo))) return "reviewer";
  throw fail(403, "Only the assignee, a helper, their manager or HR can plan this task's steps.");
};

// The fields of a step that count as a change (who changed it, and when).
const blockerKey = (blocker = {}) =>
  [blocker.hasBlocker ? 1 : 0, blocker.description || "", blocker.resolutionPlan || "", blocker.status || "Open", blocker.resolutionNote || ""].join("\u0000");

export const stepChanged = (before, after) =>
  ["title", "description", "date", "startTime", "endTime", "status", "employeeRemark"].some((key) => (before[key] ?? "") !== (after[key] ?? "")) ||
  blockerKey(before.blocker) !== blockerKey(after.blocker) ||
  String(ofId(before.helpRequest) ?? "") !== String(ofId(after.helpRequest) ?? "");

// Fills in who added and who last changed a step. A new step is added by
// the user now; an existing step keeps its author and gets the user as
// its last editor only when something changed.
export const stampStep = ({ step, existing, userId, now }) => {
  if (!existing) return { ...step, createdBy: userId, createdAt: now, updatedBy: userId, updatedAt: now };
  const kept = { createdBy: existing.createdBy ?? null, createdAt: existing.createdAt ?? null };
  if (!stepChanged(existing, step)) return { ...step, ...kept, updatedBy: existing.updatedBy ?? null, updatedAt: existing.updatedAt ?? null };
  return { ...step, ...kept, updatedBy: userId, updatedAt: now };
};

// The help requests a breakdown may link: those of the same task. ids are
// the linked ids (strings); taskRequestIds the ids of this task's requests.
// Returns the 1-based position of the first step linking another one, or 0.
export const firstForeignHelpLink = (linkedIds, taskRequestIds) => {
  const own = new Set(taskRequestIds.map(String));
  const index = linkedIds.findIndex((id) => id && !own.has(String(id)));
  return index + 1;
};
