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
