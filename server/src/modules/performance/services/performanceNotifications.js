// Performance review notifications through the bell.
//   opened         -> the employee (self-assessment due)
//   self_submitted -> the employee's manager (HR inbox when none)
//   evaluated      -> the HR inbox; when no other HR user can complete
//                     it, also each finaliser (performance.review.finalise)
//   returned       -> whoever evaluated
//   completed      -> the employee and whoever evaluated
//   cancelled      -> the employee
// Never to whoever acted. Delivery never fails the request.

import Employee from "../../employees/models/Employee.js";
import { notify } from "../../notifications/services/notify.js";
import { logger } from "../../../shared/utils/logger.js";

const idOf = (value) => (value ? String(value._id || value) : null);
const nameOf = (employee) =>
  [employee?.personal?.firstName, employee?.personal?.lastName].filter(Boolean).join(" ") || employee?.user?.name || employee?.employeeId || "An employee";

// Pure.
//   people: { employeeUserId, employeeName, managerUserId, evaluatorUserId,
//             finaliserUserIds }
export const buildPerformanceNotifications = ({ event, review, people, actorUserId = null, note = "" }) => {
  const base = { link: `/performance?review=${idOf(review)}`, performanceReview: review._id, data: { employeeName: people.employeeName || "" } };
  const period = review.periodKey;
  const withNote = note ? ` Note: ${note}` : "";
  const toUser = (userId, fields) => (userId ? [{ ...base, recipientRole: "user", recipient: idOf(userId), ...fields }] : []);
  const toHr = (fields) => [{ ...base, recipientRole: "hr", recipient: null, ...fields }];

  let out = [];
  if (event === "opened") {
    out = toUser(people.employeeUserId, { type: "PERF_REVIEW_OPENED", title: "Self-assessment due", message: `Your performance review for ${period} is open. Please complete your self-assessment.` });
  } else if (event === "self_submitted") {
    const fields = { type: "PERF_SELF_SUBMITTED", title: "Self-assessment submitted", message: `${people.employeeName} submitted the self-assessment for ${period}.` };
    out = people.managerUserId ? toUser(people.managerUserId, fields) : toHr(fields);
  } else if (event === "evaluated") {
    out = toHr({ type: "PERF_EVALUATED", title: "Performance review for HR", message: `The evaluation of ${people.employeeName} for ${period} is ready for HR review.` });
    // Finalisers other than the evaluator and the employee.
    for (const userId of people.finaliserUserIds || []) {
      if (idOf(userId) === idOf(people.evaluatorUserId) || idOf(userId) === idOf(people.employeeUserId)) continue;
      out.push(
        ...toUser(userId, {
          type: "PERF_FINALISE_NEEDED",
          title: "Review waiting for a finaliser",
          message: `No HR user other than the evaluator can complete the review of ${people.employeeName} for ${period}. You can finalise it.`,
        })
      );
    }
  } else if (event === "returned") {
    out = toUser(people.evaluatorUserId, { type: "PERF_RETURNED", title: "Evaluation returned", message: `HR returned the evaluation of ${people.employeeName} for ${period}.${withNote}` });
  } else if (event === "completed") {
    const fields = { type: "PERF_COMPLETED", title: "Performance review completed", message: `The performance review of ${people.employeeName} for ${period} is complete.` };
    out = [...toUser(people.employeeUserId, { ...fields, message: `Your performance review for ${period} is complete.` }), ...toUser(people.evaluatorUserId, fields)];
  } else if (event === "cancelled") {
    out = toUser(people.employeeUserId, { type: "PERF_CANCELLED", title: "Performance review cancelled", message: `Your performance review for ${period} was cancelled.${withNote}` });
  }

  const seen = new Set();
  return out.filter((item) => {
    const key = item.recipient || `hr|${item.type}`;
    if ((item.recipient && item.recipient === idOf(actorUserId)) || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};

export const notifyPerformanceEvent = async (event, review, { actorUser = null, note = "", finaliserUserIds = [] } = {}) => {
  try {
    const employee = await Employee.findById(idOf(review.employee))
      .select("employeeId personal.firstName personal.lastName user manager")
      .populate("user", "name")
      .populate({ path: "manager", select: "user employmentStatus" })
      .lean();
    const manager = employee?.manager && ["active", "probation"].includes(employee.manager.employmentStatus) ? employee.manager : null;
    const notifications = buildPerformanceNotifications({
      event,
      review,
      people: {
        employeeUserId: idOf(employee?.user),
        employeeName: nameOf(employee),
        managerUserId: idOf(manager?.user),
        evaluatorUserId: idOf(review.managerEvaluation?.by),
        finaliserUserIds,
      },
      actorUserId: actorUser?._id,
      note,
    });
    if (notifications.length) await notify(notifications);
  } catch (error) {
    logger.error(`Performance notification (${event}) failed`, { error: error });
  }
};
