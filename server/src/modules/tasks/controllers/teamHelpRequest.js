// Team help requests (rules: tasks/services/helpRequestRules.js).
// Every status change is a conditional update on the current status, so
// two people acting at once can't both succeed, and each one is recorded
// in the request's history.

import TeamHelpRequest from "../models/TeamHelpRequest.js";
import TaskAssignment from "../models/TaskAssignment.js";
import Employee from "../../employees/models/Employee.js";
import Company from "../../organization/models/Company.js";
import { wrap } from "../../../shared/utils/wrap.js";
import { number, objectId, oneOf, text } from "../../../shared/validation/inputs.js";
import { getUserPermissionCodes } from "../../users/services/permissionService.js";
import { assertInScope, scopedEmployeeIds } from "../../employees/services/teamScope.js";
import {
  ACTIVE_EMPLOYEE,
  HR_REVIEW_PERMISSIONS,
  assertCanCancel,
  assertCanCreate,
  assertCanReview,
  assertCanRevoke,
  helpListFilter,
  helperDecision,
  helperProgress,
  needsReview,
  pickReviewer,
  reviewDecision,
  viewerActions,
} from "../services/helpRequestRules.js";
import { notifyHelpEvent } from "../services/helpRequestNotifications.js";
import { HELP_STATUSES } from "../models/TeamHelpRequest.js";

const conflict = (message) => Object.assign(new Error(message), { statusCode: 409 });
const notFound = (message = "Help request not found") => Object.assign(new Error(message), { statusCode: 404 });

// Older clients send accept / decline / approve / reject.
const DECISIONS = { accept: "accepted", decline: "declined", approve: "approved", reject: "rejected" };
const decisionOf = (value) => DECISIONS[value] || value;

const person = {
  select: "employeeId personal.firstName personal.lastName department designation user manager",
  populate: { path: "user", select: "name email" },
};

const populateRequest = (query) =>
  query
    .populate({ path: "task", select: "title status progress dueDate assignedTo isActive" })
    .populate({ path: "requestedBy", ...person })
    .populate({ path: "helper", ...person })
    .populate("manager", "name email")
    .populate("managerResponse.respondedBy", "name email")
    .populate("revocation.revokedBy", "name email")
    .populate("history.by", "name email");

const isHrReviewer = (permissions = []) => HR_REVIEW_PERMISSIONS.every((code) => permissions.includes(code));

const entry = (req, action, fromStatus, toStatus, extra = {}) => ({
  action,
  fromStatus,
  toStatus,
  by: req.user._id,
  byEmployee: req.employee?._id || null,
  at: new Date(),
  ...extra,
});

// Moves a request from one of `from` to `to`; null when someone else got
// there first.
const transition = (id, from, set, history, extra = {}) =>
  TeamHelpRequest.findOneAndUpdate(
    { _id: id, status: { $in: from } },
    { $set: set, $push: { history, ...(extra.contribution ? { contributions: extra.contribution } : {}) } },
    { returnDocument: "after", runValidators: true }
  );

const loadRequest = async (id) => {
  objectId(id, { label: "Help request", required: true });
  const request = await TeamHelpRequest.findById(id);
  if (!request) throw notFound();
  return request;
};

// Adds the helper to the task once help is approved.
const grantHelper = async (request, approverUserId) => {
  const result = await TaskAssignment.updateOne(
    { _id: request.task, isActive: true, status: { $ne: "Completed" }, "helpers.employee": { $ne: request.helper } },
    {
      $push: {
        helpers: { employee: request.helper, approvedBy: approverUserId, approvedAt: new Date() },
        activityHistory: { actorUser: approverUserId, action: "helper_added", details: "Helper added through a help request", createdAt: new Date() },
      },
    }
  );
  if (result.matchedCount) return true;
  // Already a helper is fine; a closed task isn't.
  return Boolean(await TaskAssignment.exists({ _id: request.task, isActive: true, "helpers.employee": request.helper }));
};

const removeHelper = (request, userId) =>
  TaskAssignment.updateOne(
    { _id: request.task, "helpers.employee": request.helper },
    {
      $pull: { helpers: { employee: request.helper } },
      $push: { activityHistory: { actorUser: userId, action: "helper_removed", details: "Help request ended", createdAt: new Date() } },
    }
  );

// =====================================
// LIST
// help_request.org.read: everything; otherwise requests the user made,
// helps on or reviews. ?view=requested|helping|reviewing, ?status=
// =====================================

export const listHelpRequests = wrap(async (req, res) => {
  const status = oneOf(req.query?.status, HELP_STATUSES, { label: "Status" });
  const filter = helpListFilter({
    isOrg: (req.permissions || []).includes("help_request.org.read"),
    employee: req.employee,
    user: req.user,
    view: req.query?.view,
    status,
  });
  const requests = await populateRequest(TeamHelpRequest.find(filter)).sort({ createdAt: -1 }).limit(500).lean();
  const canReview = (req.permissions || []).includes("help_request.manage");
  const isHr = isHrReviewer(req.permissions);
  res.json({
    count: requests.length,
    requests: requests.map((request) => ({ ...request, ...viewerActions({ request, user: req.user, employee: req.employee, canReview, isHr }) })),
  });
});

// =====================================
// PEOPLE WHO CAN HELP: active employees of the requester's company, each
// marked whether a manager's review will be needed.
// =====================================

export const listTeamMembers = wrap(async (req, res) => {
  if (!req.employee) return res.status(403).json({ message: "Employee profile not found" });
  const company = req.employee.company ? await Company.findById(req.employee.company).select("helpRequestAlwaysReview").lean() : null;
  const filter = { _id: { $ne: req.employee._id }, employmentStatus: { $in: [...ACTIVE_EMPLOYEE] } };
  if (req.employee.company) filter.company = req.employee.company;

  const employees = await Employee.find(filter)
    .select("employeeId personal.firstName personal.lastName department designation manager user")
    .populate("user", "name email")
    .sort({ employeeId: 1 })
    .limit(1000)
    .lean();

  const list = employees.map(({ manager, ...employee }) => ({
    ...employee,
    sameTeam: String(manager || "") === String(req.employee.manager || "-"),
    needsReview: needsReview({ requester: req.employee, helper: { manager }, alwaysReview: company?.helpRequestAlwaysReview }),
  }));
  // Teammates first.
  list.sort((a, b) => Number(b.sameTeam) - Number(a.sameTeam));
  res.json({ count: list.length, employees: list, members: list });
});

// =====================================
// CREATE (the task's assignee)
// =====================================

export const createHelpRequest = wrap(async (req, res) => {
  const taskId = objectId(req.body?.taskId, { label: "Task", required: true });
  const helperId = objectId(req.body?.helperId, { label: "Helper", required: true });
  const reason = text(req.body?.reason, { label: "Reason", min: 10, max: 500, required: true });

  const [task, helper] = await Promise.all([TaskAssignment.findById(taskId), Employee.findById(helperId).select("employmentStatus manager user")]);
  assertCanCreate({ requester: req.employee, helper, task });

  const company = req.employee.company ? await Company.findById(req.employee.company).select("helpRequestAlwaysReview").lean() : null;
  const reviewRequired = needsReview({ requester: req.employee, helper, alwaysReview: company?.helpRequestAlwaysReview });

  let reviewer = null;
  if (reviewRequired && helper.manager) {
    const helperManager = await Employee.findById(helper.manager).select("employmentStatus user").lean();
    const codes = helperManager?.user ? await getUserPermissionCodes(helperManager.user) : [];
    reviewer = pickReviewer({ requester: req.employee, helper, helperManager, managerCanReview: codes.includes("help_request.manage") });
  }

  if (await TeamHelpRequest.exists({ task: taskId, requestedBy: req.employee._id, helper: helperId, status: { $in: ["Pending Helper", "Pending Manager", "Approved", "In Progress"] } })) {
    throw conflict("An open help request already exists for this employee and task");
  }

  let request;
  try {
    request = await TeamHelpRequest.create({
      task: taskId,
      requestedBy: req.employee._id,
      helper: helperId,
      manager: reviewer?.userId || null,
      reviewerEmployee: reviewer?.employeeId || null,
      reviewRequired,
      reason,
      status: "Pending Helper",
      history: [entry(req, "created", null, "Pending Helper", { note: reason })],
    });
  } catch (error) {
    if (error.code === 11000) throw conflict("An open help request already exists");
    throw error;
  }

  await notifyHelpEvent("created", request, { actorUser: req.user, taskTitle: task.title });
  res.status(201).json({ message: "Help request sent to the selected employee", request: await populateRequest(TeamHelpRequest.findById(request._id)) });
});

// =====================================
// HELPER ACCEPTS OR DECLINES
// =====================================

export const respondToHelpRequest = wrap(async (req, res) => {
  const note = text(req.body?.note, { label: "Note", max: 500 }) || "";
  const decision = decisionOf(req.body?.decision);
  const request = await loadRequest(req.params.id);
  const { toStatus, action } = helperDecision({ request, employee: req.employee, decision });

  let updated = await transition(
    request._id,
    ["Pending Helper"],
    { status: toStatus, "helperResponse.decision": decision, "helperResponse.note": note, "helperResponse.respondedAt": new Date() },
    entry(req, action, "Pending Helper", toStatus, { note })
  );
  if (!updated) throw conflict("This request has already been answered");

  // No review needed: approved now, and the helper joins the task.
  if (toStatus === "Approved" && !(await grantHelper(updated, req.user._id))) {
    updated = await transition(updated._id, ["Approved"], { status: "Cancelled" }, entry(req, "cancelled", "Approved", "Cancelled", { note: "The task is closed." }));
    throw conflict("The task is no longer open, so the request was closed.");
  }

  await notifyHelpEvent(action, updated, { actorUser: req.user, note });
  res.json({
    message: action === "declined" ? "Help request declined" : toStatus === "Approved" ? "Help request accepted. You're now a helper on the task." : "Help request accepted and sent for review",
    request: await populateRequest(TeamHelpRequest.findById(updated._id)),
  });
});

// =====================================
// REVIEWER (the helper's manager, or HR when nobody can) APPROVES OR REJECTS
// =====================================

export const respondToManagerHelpRequest = wrap(async (req, res) => {
  const note = text(req.body?.note, { label: "Note", max: 500 }) || "";
  const decision = decisionOf(req.body?.decision);
  const request = await loadRequest(req.params.id);
  const { viaFallback } = assertCanReview({ request, user: req.user, employee: req.employee, isHr: isHrReviewer(req.permissions) });
  const { toStatus, action } = reviewDecision({ request, decision });

  const updated = await transition(
    request._id,
    ["Pending Manager"],
    { status: toStatus, "managerResponse.decision": decision, "managerResponse.note": note, "managerResponse.respondedBy": req.user._id, "managerResponse.respondedAt": new Date() },
    entry(req, action, "Pending Manager", toStatus, { note, viaFallback })
  );
  if (!updated) throw conflict("This request has already been reviewed");

  if (toStatus === "Approved" && !(await grantHelper(updated, req.user._id))) {
    // Back to waiting: the task closed in the meantime.
    await TeamHelpRequest.updateOne({ _id: updated._id, status: "Approved" }, { $set: { status: "Pending Manager", "managerResponse.decision": null }, $pop: { history: 1 } });
    throw conflict("The task is no longer active or is completed, so help can't be approved.");
  }

  await notifyHelpEvent(action, updated, { actorUser: req.user, note });
  res.json({
    message: action === "approved" ? "Help request approved. Helper access has been granted." : "Help request rejected",
    request: await populateRequest(TeamHelpRequest.findById(updated._id)),
  });
});

// =====================================
// HELPER REPORTS PROGRESS (100 = completed): the contribution history
// =====================================

export const updateHelpProgress = wrap(async (req, res) => {
  const progress = number(req.body?.progress, { label: "Progress", min: 0, max: 100, required: true });
  const hours = number(req.body?.hours, { label: "Hours", min: 0, max: 24, decimals: 2 }) ?? 0;
  const note = text(req.body?.note, { label: "Note", max: 1000 }) || "";
  const request = await loadRequest(req.params.id);
  const { toStatus, action } = helperProgress({ request, employee: req.employee, progress });

  const updated = await transition(
    request._id,
    [request.status],
    { status: toStatus, progress, ...(toStatus === "Completed" ? { completedAt: new Date() } : {}) },
    entry(req, action, request.status, toStatus, { note }),
    { contribution: { by: req.employee._id, progress, hours, note, at: new Date() } }
  );
  if (!updated) throw conflict("The request changed; reload and try again.");

  await notifyHelpEvent(action, updated, { actorUser: req.user, note });
  res.json({ message: toStatus === "Completed" ? "Help marked completed" : "Progress saved", request: await populateRequest(TeamHelpRequest.findById(updated._id)) });
});

// =====================================
// REQUESTER CANCELS (while open)
// =====================================

export const cancelHelpRequest = wrap(async (req, res) => {
  const request = await loadRequest(req.params.id);
  assertCanCancel({ request, employee: req.employee });
  const from = request.status;

  const updated = await transition(request._id, [from], { status: "Cancelled" }, entry(req, "cancelled", from, "Cancelled"));
  if (!updated) throw conflict("The request changed; reload and try again.");
  if (["Approved", "In Progress"].includes(from)) await removeHelper(updated, req.user._id);

  await notifyHelpEvent("cancelled", updated, { actorUser: req.user, waitedForReview: from === "Pending Manager" });
  res.json({ message: "Help request cancelled", request: updated });
});

// =====================================
// REVIEWER OR HR REVOKES APPROVED HELP
// =====================================

export const revokeHelpRequest = wrap(async (req, res) => {
  const note = text(req.body?.note, { label: "Note", max: 500 }) || "";
  const request = await loadRequest(req.params.id);
  assertCanRevoke({ request });
  // The assigned reviewer, or HR in their place.
  const { viaFallback } = assertCanReview({ request, user: req.user, employee: req.employee, isHr: isHrReviewer(req.permissions) });
  const from = request.status;

  const updated = await transition(
    request._id,
    [from],
    { status: "Revoked", "revocation.note": note, "revocation.revokedBy": req.user._id, "revocation.revokedAt": new Date() },
    entry(req, "revoked", from, "Revoked", { note, viaFallback })
  );
  if (!updated) throw conflict("The request changed; reload and try again.");
  await removeHelper(updated, req.user._id);

  await notifyHelpEvent("revoked", updated, { actorUser: req.user, note });
  res.json({ message: "Helper access revoked", request: updated });
});

// =====================================
// A HELPER'S CONTRIBUTIONS: the help they gave and their updates.
// Own; a manager their team's; HR everyone's.
// =====================================

export const helperContributions = wrap(async (req, res) => {
  const employeeId = objectId(req.query?.employee, { label: "Employee" }) || String(req.employee?._id || "");
  if (!employeeId) return res.status(400).json({ message: "Choose an employee." });
  const { employeeIds } = await scopedEmployeeIds({ permissions: req.permissions, employee: req.employee, org: "help_request.org.read", team: "task_assignment.team.read", includeInactive: true });
  assertInScope(employeeIds, employeeId, "You can see only your own help and your team's.");

  const requests = await TeamHelpRequest.find({ helper: employeeId, status: { $in: ["Approved", "In Progress", "Completed", "Revoked", "Cancelled"] } })
    .populate({ path: "task", select: "title status dueDate" })
    .populate({ path: "requestedBy", ...person })
    .sort({ createdAt: -1 })
    .limit(500)
    .lean();

  const hours = requests.reduce((sum, r) => sum + (r.contributions || []).reduce((s, c) => s + (c.hours || 0), 0), 0);
  res.json({
    employee: employeeId,
    completed: requests.filter((r) => r.status === "Completed").length,
    hours: Math.round(hours * 100) / 100,
    requests,
  });
});
