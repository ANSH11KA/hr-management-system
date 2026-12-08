// Help request notifications through the bell.
//   created          -> the helper
//   accepted         -> the requester; the reviewer (or the HR inbox) when
//                       a review is needed
//   declined         -> the requester
//   approved/rejected-> the requester and the helper
//   started/progress -> the requester
//   completed        -> the requester
//   cancelled        -> the helper (and the reviewer while it waited for them)
//   revoked          -> the requester and the helper
// Never to whoever did it. Delivery never fails the request.

import Employee from "../../employees/models/Employee.js";
import { notify } from "../../notifications/services/notify.js";
import { logger } from "../../../shared/utils/logger.js";

const idOf = (value) => (value ? String(value._id || value) : null);

const nameOf = (employee) =>
  [employee?.personal?.firstName, employee?.personal?.lastName].filter(Boolean).join(" ") || employee?.user?.name || employee?.employeeId || "Someone";

// Pure.
//   people: { requesterUserId, requesterName, helperUserId, helperName,
//             reviewerUserId (null = HR inbox) }
//   request: { _id, status, reviewRequired, progress }, taskTitle
export const buildHelpNotifications = ({ event, request, taskTitle = "a task", people, actorUserId = null, note = "" }) => {
  const base = { link: `/tasks?help=${idOf(request)}`, helpRequest: request._id, taskAssignment: request.task?._id || request.task || null, data: { employeeName: people.requesterName || "" } };
  const toUser = (userId, fields) => (userId ? [{ ...base, recipientRole: "user", recipient: idOf(userId), ...fields }] : []);
  const toReviewer = (fields) => (people.reviewerUserId ? toUser(people.reviewerUserId, fields) : [{ ...base, recipientRole: "hr", recipient: null, ...fields }]);
  const what = `"${taskTitle}"`;
  const withNote = note ? ` Note: ${note}` : "";

  const out = [];
  if (event === "created") {
    out.push(...toUser(people.helperUserId, { type: "HELP_REQUESTED", title: "Help requested", message: `${people.requesterName} asked for your help on ${what}.` }));
  } else if (event === "accepted") {
    const next = request.status === "Pending Manager" ? " It now waits for a manager's review." : " You can start working together.";
    out.push(...toUser(people.requesterUserId, { type: "HELP_ACCEPTED", title: "Help accepted", message: `${people.helperName} agreed to help on ${what}.${next}` }));
    if (request.status === "Pending Manager") {
      out.push(...toReviewer({ type: "HELP_REVIEW_NEEDED", title: "Help request to review", message: `${people.requesterName} asked ${people.helperName} for help on ${what}.` }));
    }
  } else if (event === "declined") {
    out.push(...toUser(people.requesterUserId, { type: "HELP_DECLINED", title: "Help declined", message: `${people.helperName} can't help on ${what}.${withNote}` }));
  } else if (event === "approved" || event === "rejected") {
    const fields = event === "approved"
      ? { type: "HELP_APPROVED", title: "Help approved", message: `Help from ${people.helperName} on ${what} was approved.${withNote}` }
      : { type: "HELP_REJECTED", title: "Help not approved", message: `Help from ${people.helperName} on ${what} was not approved.${withNote}` };
    out.push(...toUser(people.requesterUserId, fields), ...toUser(people.helperUserId, fields));
  } else if (event === "started" || event === "progress") {
    out.push(...toUser(people.requesterUserId, { type: "HELP_PROGRESS", title: "Help in progress", message: `${people.helperName} is at ${request.progress ?? 0}% on ${what}.${withNote}` }));
  } else if (event === "completed") {
    out.push(...toUser(people.requesterUserId, { type: "HELP_COMPLETED", title: "Help completed", message: `${people.helperName} finished helping on ${what}.${withNote}` }));
  } else if (event === "cancelled") {
    const fields = { type: "HELP_CANCELLED", title: "Help request cancelled", message: `${people.requesterName} cancelled the request for help on ${what}.` };
    out.push(...toUser(people.helperUserId, fields));
    if (request.waitedForReview) out.push(...toReviewer(fields));
  } else if (event === "revoked") {
    const fields = { type: "HELP_REVOKED", title: "Help revoked", message: `Help from ${people.helperName} on ${what} was revoked.${withNote}` };
    out.push(...toUser(people.requesterUserId, fields), ...toUser(people.helperUserId, fields));
  }

  const seen = new Set();
  return out.filter((item) => {
    const key = item.recipientRole === "hr" ? `hr|${item.type}` : item.recipient;
    if ((item.recipient && item.recipient === idOf(actorUserId)) || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};

export const notifyHelpEvent = async (event, request, { actorUser = null, note = "", taskTitle, waitedForReview = false } = {}) => {
  try {
    if (!request) return;
    const employees = await Employee.find({ _id: { $in: [request.requestedBy, request.helper].map(idOf).filter(Boolean) } })
      .select("employeeId personal.firstName personal.lastName user")
      .populate("user", "name")
      .lean();
    const byId = new Map(employees.map((employee) => [String(employee._id), employee]));
    const requester = byId.get(idOf(request.requestedBy));
    const helper = byId.get(idOf(request.helper));
    const notifications = buildHelpNotifications({
      event,
      request: { ...(request.toObject ? request.toObject() : request), waitedForReview },
      taskTitle: taskTitle || request.task?.title,
      people: {
        requesterUserId: idOf(requester?.user),
        requesterName: nameOf(requester),
        helperUserId: idOf(helper?.user),
        helperName: nameOf(helper),
        reviewerUserId: idOf(request.manager),
      },
      actorUserId: actorUser?._id,
      note,
    });
    if (notifications.length) await notify(notifications);
  } catch (error) {
    logger.error(`Help request notification (${event}) failed`, { error: error });
  }
};
