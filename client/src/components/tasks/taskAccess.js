// What the user may do with tasks, from their permissions (the server
// checks again: tasks/services/taskAssignmentRules.js).

export const STATUS_FLOW = {
  Pending: ["In Progress", "On Hold", "Completed"],
  "In Progress": ["On Hold", "Completed"],
  "On Hold": ["In Progress", "Completed"],
  Completed: [],
};

// Task list filters sent to the server (TaskFilters, useTaskAssignments).
export const EMPTY_FILTERS = { status: "All", priority: "All", view: "all", overdue: false, employee: "" };

// The current status and the ones that may follow it.
export const statusChoices = (current) => [current, ...(STATUS_FLOW[current] || [])];

const idOf = (value) => (value ? String(value._id || value.id || value) : "");

export const taskPermissions = (user) => {
  const codes = new Set(Array.isArray(user?.permissions) ? user.permissions : []);
  const org = codes.has("task_assignment.org.read");
  const team = codes.has("task_assignment.team.read");
  return {
    canCreate: codes.has("task_assignment.create"),
    // Assign to others: HR anyone, managers their team.
    canAssignOthers: codes.has("task_assignment.create") && (org || team),
    canReview: codes.has("task_assignment.review"),
    canProgress: codes.has("task_assignment.progress"),
    canHelpRequest: codes.has("help_request.create"),
    hasProfile: Boolean(user?.hasEmployeeProfile),
    scope: org ? "org" : team ? "team" : "own",
    userId: idOf(user?.id || user?._id),
  };
};

export const isAssigneeOf = (task, userId) => Boolean(userId) && idOf(task?.assignedTo?.user) === userId;

export const isHelperOn = (task, userId) =>
  Boolean(userId) && (task?.helpers || []).some((helper) => idOf(helper.employee?.user) === userId);

export const isAssignerOf = (task, userId) => Boolean(userId) && idOf(task?.assignedBy) === userId;

// The assignee or a helper works on the task (progress, breakdown).
export const canWorkOn = (task, perms) => perms.canProgress && (isAssigneeOf(task, perms.userId) || isHelperOn(task, perms.userId));

// Review remarks and deactivation: a reviewer, not on their own task
// (unless they created it, for deactivation).
export const canReviewTask = (task, perms) => perms.canReview && !isAssigneeOf(task, perms.userId);

export const canDeactivateTask = (task, perms) =>
  perms.canReview && (!isAssigneeOf(task, perms.userId) || isAssignerOf(task, perms.userId));

export const assignedByLabel = (task) =>
  ({ self: "Self-assigned", manager: "Assigned by manager", hr: "Assigned by HR" })[task?.assignedByKind] ||
  (task?.isSelfAssigned ? "Self-assigned" : "Assigned");

// Planning breakdown steps: the assignee or a helper, and anyone who
// oversees the task (a manager for their team, HR for anyone). The server
// checks again (breakdownEditorRole).
export const canPlanBreakdown = (task, perms) => canWorkOn(task, perms) || canReviewTask(task, perms);
