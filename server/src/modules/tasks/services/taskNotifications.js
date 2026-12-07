// Task notifications through the bell (Notification, recipientRole "user").
//   assigned        -> the assignee (not for a self-assigned task)
//   status_changed  -> the assigner and the assignee
//   commented       -> the assignee, the helpers and the assigner
//   reopened        -> the assignee and the helpers
//   helper_added    -> the new helper and the assignee
// Nobody is notified about their own action. Delivery never fails the
// request that caused it.

import Employee from "../../employees/models/Employee.js";
import { notify } from "../../notifications/services/notify.js";
import { logger } from "../../../shared/utils/logger.js";

const idOf = (value) => (value ? String(value._id || value) : null);

const nameOf = (employee) =>
  [employee?.personal?.firstName, employee?.personal?.lastName].filter(Boolean).join(" ") || employee?.user?.name || employee?.employeeId || "Someone";

const shortText = (value, max = 120) => (value && value.length > max ? `${value.slice(0, max - 3)}...` : value || "");

// Pure. Returns Notification documents to insert.
//   people: { assigneeUserId, assigneeEmployeeId, assigneeName,
//             assignerUserId, helperUserIds[], newHelperUserId }
//   actorUserId, actorName: who did it
//   extra: { fromStatus, toStatus, comment, reason }
export const buildTaskNotifications = ({ event, task, people, actorUserId = null, actorName = "Someone", extra = {} }) => {
  const title = task.title || "a task";
  const base = {
    recipientRole: "user",
    link: `/tasks?task=${idOf(task)}`,
    taskAssignment: task._id,
    employee: people.assigneeEmployeeId || null,
    data: { employeeName: people.assigneeName || "" },
  };
  const to = (userIds, fields) => [...new Set(userIds.map(idOf).filter(Boolean))].map((recipient) => ({ ...base, recipient, ...fields }));
  const helpers = people.helperUserIds || [];

  let out = [];
  if (event === "assigned" && !task.isSelfAssigned) {
    out = to([people.assigneeUserId], { type: "TASK_ASSIGNED", title: "New task", message: `${actorName} assigned you "${title}".` });
  } else if (event === "status_changed") {
    out = to([people.assignerUserId, people.assigneeUserId], {
      type: "TASK_STATUS_CHANGED",
      title: "Task status changed",
      message: `${actorName} moved "${title}" from ${extra.fromStatus} to ${extra.toStatus}.`,
    });
  } else if (event === "commented") {
    out = to([people.assigneeUserId, people.assignerUserId, ...helpers], {
      type: "TASK_COMMENTED",
      title: "New comment on a task",
      message: `${actorName} on "${title}": ${shortText(extra.comment)}`,
    });
  } else if (event === "reopened") {
    out = to([people.assigneeUserId, ...helpers], {
      type: "TASK_REOPENED",
      title: "Task reopened",
      message: `${actorName} reopened "${title}". Reason: ${shortText(extra.reason)}`,
    });
  } else if (event === "helper_added") {
    out = [
      ...to([people.newHelperUserId], { type: "TASK_HELPER_ADDED", title: "You're helping on a task", message: `${actorName} added you as a helper on "${title}".` }),
      ...to([people.assigneeUserId], { type: "TASK_HELPER_ADDED", title: "Helper added to your task", message: `${actorName} added a helper to "${title}".` }),
    ];
  }

  // Never to the actor; one notification per recipient.
  const seen = new Set();
  return out.filter((item) => {
    if (item.recipient === idOf(actorUserId) || seen.has(item.recipient)) return false;
    seen.add(item.recipient);
    return true;
  });
};

// Loads the people on the task and sends. options: { actorUser,
// actorEmployee, newHelperEmployeeId, fromStatus, toStatus, comment, reason }
export const notifyTaskEvent = async (event, task, options = {}) => {
  try {
    if (!task) return;
    const employeeIds = [task.assignedTo, ...(task.helpers || []).map((h) => h.employee), options.newHelperEmployeeId].map(idOf).filter(Boolean);
    const employees = await Employee.find({ _id: { $in: employeeIds } })
      .select("employeeId personal.firstName personal.lastName user")
      .populate("user", "name")
      .lean();
    const byId = new Map(employees.map((employee) => [String(employee._id), employee]));
    const userOf = (employeeId) => idOf(byId.get(idOf(employeeId))?.user);
    const assignee = byId.get(idOf(task.assignedTo));

    const people = {
      assigneeUserId: userOf(task.assignedTo),
      assigneeEmployeeId: assignee?._id || null,
      assigneeName: nameOf(assignee),
      assignerUserId: idOf(task.assignedBy),
      helperUserIds: (task.helpers || []).map((h) => userOf(h.employee)),
      newHelperUserId: userOf(options.newHelperEmployeeId),
    };
    const actorName = options.actorEmployee ? nameOf(options.actorEmployee) : options.actorUser?.name || "Someone";
    const notifications = buildTaskNotifications({ event, task, people, actorUserId: options.actorUser?._id, actorName, extra: options });
    if (notifications.length) await notify(notifications);
  } catch (error) {
    logger.error(`Task notification (${event}) failed`, { error: error });
  }
};
