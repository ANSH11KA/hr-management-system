// Team help request rules. Pure: no database.
//
// Flow: Pending Helper -> (helper accepts) Pending Manager or, when no
// review is needed, Approved -> (reviewer approves) Approved -> (helper
// reports progress) In Progress -> (helper) Completed.
// Ends: Declined by Helper, Rejected by Manager, Cancelled (requester,
// while open), Revoked (reviewer or HR, once approved).
//
// Review: needed when the helper reports to a different manager than the
// requester, or always when the requester's company says so
// (Company.helpRequestAlwaysReview). The reviewer is the helper's manager;
// HR reviews when nobody can (no manager, an inactive one, one without
// help_request.manage, or one who is the requester or the helper).
// Nobody acts on their own request: the requester and the helper never
// review it.

import { sameId } from "../../employees/services/teamScope.js";

export const OPEN_STATUSES = Object.freeze(["Pending Helper", "Pending Manager", "Approved", "In Progress"]);
export const WORKING_STATUSES = Object.freeze(["Approved", "In Progress"]);
export const ACTIVE_EMPLOYEE = Object.freeze(["active", "probation"]);

// The permissions an HR reviewer needs (organisation scope + manage).
export const HR_REVIEW_PERMISSIONS = Object.freeze(["help_request.org.read", "help_request.manage"]);

const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });

// sameId is false when either is missing, so someone without a manager
// always needs a review.
export const needsReview = ({ requester, helper, alwaysReview = false }) =>
  Boolean(alwaysReview) || !sameId(requester?.manager, helper?.manager);

// The reviewer for a request that needs one: { userId, employeeId } of the
// helper's manager, or null for HR.
//   helperManager       the helper's manager (Employee, with user) or null
//   managerCanReview    that manager's user has help_request.manage
export const pickReviewer = ({ requester, helper, helperManager, managerCanReview }) => {
  if (!helperManager?.user || !ACTIVE_EMPLOYEE.includes(helperManager.employmentStatus)) return null;
  if (!managerCanReview) return null;
  if (sameId(helperManager, requester) || sameId(helperManager, helper)) return null;
  return { userId: helperManager.user?._id ?? helperManager.user, employeeId: helperManager._id };
};

export const assertCanCreate = ({ requester, helper, task }) => {
  if (!requester) throw fail(403, "Employee profile not found");
  if (!ACTIVE_EMPLOYEE.includes(requester.employmentStatus)) throw fail(403, "Only active or probation employees can request help");
  if (!task || !task.isActive || !sameId(task.assignedTo, requester)) throw fail(404, "Active task assigned to you was not found");
  if (task.status === "Completed") throw fail(400, "You cannot request help for a completed task");
  if (!helper || !ACTIVE_EMPLOYEE.includes(helper.employmentStatus)) throw fail(400, "The selected helper must be an active or probation employee");
  if (sameId(helper, requester)) throw fail(400, "You cannot request help from yourself");
  if ((task.helpers || []).some((item) => sameId(item.employee, helper))) throw fail(409, "This employee is already a helper on the task");
};

// The helper's answer: accepted goes to review or straight to Approved.
export const helperDecision = ({ request, employee, decision }) => {
  if (!sameId(request.helper, employee)) throw fail(404, "Pending help request not found, or you are not the selected helper");
  if (request.status !== "Pending Helper") throw fail(409, "This request isn't waiting for the helper.");
  if (decision === "declined") return { toStatus: "Declined by Helper", action: "declined" };
  if (decision !== "accepted") throw fail(400, "Decision must be accepted or declined");
  return { toStatus: request.reviewRequired === false ? "Approved" : "Pending Manager", action: "accepted" };
};

// Who may approve, reject or revoke: the assigned reviewer, or HR in
// their place (always when no manager could review; also when the
// reviewer can't act any more). Returns { viaFallback }.
//   isHr: the user has HR_REVIEW_PERMISSIONS
export const assertCanReview = ({ request, user, employee, isHr }) => {
  if (sameId(employee, request.requestedBy) || sameId(employee, request.helper)) {
    throw fail(403, "You can't review a help request you made or are helping on.");
  }
  if (request.manager && sameId(user, request.manager)) return { viaFallback: false };
  if (isHr) return { viaFallback: true };
  if (request.manager) throw fail(403, "You can review only requests assigned to you");
  throw fail(403, "Only HR can review this request: no manager can.");
};

export const reviewDecision = ({ request, decision }) => {
  if (request.status !== "Pending Manager") throw fail(409, "This request isn't waiting for a review.");
  if (decision === "approved") return { toStatus: "Approved", action: "approved" };
  if (decision === "rejected") return { toStatus: "Rejected by Manager", action: "rejected" };
  throw fail(400, "Decision must be approved or rejected");
};

// The helper's progress update (0..100). 100 completes the request.
export const helperProgress = ({ request, employee, progress }) => {
  if (!sameId(request.helper, employee)) throw fail(403, "Only the helper updates the progress of their help.");
  if (!WORKING_STATUSES.includes(request.status)) throw fail(409, "Progress can be reported only on approved help.");
  if (!Number.isInteger(progress) || progress < 0 || progress > 100) throw fail(400, "Progress must be a whole number from 0 to 100.");
  const toStatus = progress === 100 ? "Completed" : "In Progress";
  return { toStatus, action: toStatus === "Completed" ? "completed" : request.status === "Approved" ? "started" : "progress" };
};

export const assertCanCancel = ({ request, employee }) => {
  if (!sameId(request.requestedBy, employee)) throw fail(403, "Only the person who asked for help can cancel the request.");
  if (!OPEN_STATUSES.includes(request.status)) throw fail(409, "Only an open request can be cancelled.");
};

export const assertCanRevoke = ({ request }) => {
  if (!WORKING_STATUSES.includes(request.status)) throw fail(409, "Only approved help can be revoked.");
};

// What the viewer can do with a request (for the screens; every action is
// checked again on the server).
//   canReview: the user has help_request.manage; isHr: HR_REVIEW_PERMISSIONS
export const viewerActions = ({ request, user, employee, canReview = false, isHr = false }) => {
  const isRequester = sameId(employee, request.requestedBy);
  const isHelper = sameId(employee, request.helper);
  let reviewer = false;
  if (canReview && !isRequester && !isHelper) {
    reviewer = (request.manager && sameId(user, request.manager)) || isHr;
  }
  return {
    canHelperRespond: isHelper && request.status === "Pending Helper",
    canManagerRespond: Boolean(reviewer) && request.status === "Pending Manager",
    canProgress: isHelper && WORKING_STATUSES.includes(request.status),
    canCancel: isRequester && OPEN_STATUSES.includes(request.status),
    canRevoke: Boolean(reviewer) && WORKING_STATUSES.includes(request.status),
  };
};

// The listing filter. view: requested | helping | reviewing (default all
// the user is part of); org scope (help_request.org.read) sees everything.
export const helpListFilter = ({ isOrg, employee, user, view, status }) => {
  const mine = [];
  if (employee?._id) mine.push({ requestedBy: employee._id }, { helper: employee._id });
  if (user?._id) mine.push({ manager: user._id });

  // HR also reviews requests nobody else can (no reviewer).
  if (isOrg) mine.push({ manager: null, reviewRequired: true, status: "Pending Manager" });

  const filter = {};
  if (view === "requested") filter.requestedBy = employee?._id ?? null;
  else if (view === "helping") filter.helper = employee?._id ?? null;
  else if (view === "reviewing") {
    filter.$or = isOrg ? [{ manager: user?._id ?? null }, { manager: null, reviewRequired: true }] : [{ manager: user?._id ?? null }];
  } else if (view !== undefined && view !== "all") throw fail(400, "View must be requested, helping or reviewing.");

  if (!isOrg && (view === undefined || view === "all")) filter.$or = mine.length ? mine : [{ _id: null }];
  if (status !== undefined) filter.status = status;
  return filter;
};
