// DAR notifications through the bell.
//   submitted / resubmitted -> the employee's reporting manager, or the HR
//                              inbox when they have none
//   approved / rejected / revision -> the employee
// Never to whoever did it. Delivery never fails the request.

import Employee from "../../employees/models/Employee.js";
import { notify } from "../../notifications/services/notify.js";
import { logger } from "../../../shared/utils/logger.js";

const idOf = (value) => (value ? String(value._id || value) : null);

const nameOf = (employee) =>
  [employee?.personal?.firstName, employee?.personal?.lastName].filter(Boolean).join(" ") || employee?.user?.name || employee?.employeeId || "An employee";

// Pure.
//   people: { employeeUserId, employeeName, managerUserId (null = HR inbox) }
export const buildDarNotifications = ({ event, report, people, actorUserId = null, remarks = "" }) => {
  const base = { link: `/reports?report=${idOf(report)}`, dailyReport: report._id, data: { employeeName: people.employeeName || "" } };
  const day = report.reportDate;
  const withRemarks = remarks ? ` Remarks: ${remarks}` : "";
  // The link opens the tab the recipient needs: the reviewer's team list,
  // or the owner's "My reports" (a manager's own DAR too).
  const reviewerBase = { ...base, link: `${base.link}&tab=team` };
  const ownerBase = { ...base, link: `${base.link}&tab=mine` };
  const toReviewer = (fields) =>
    people.managerUserId ? [{ ...reviewerBase, recipientRole: "user", recipient: idOf(people.managerUserId), ...fields }] : [{ ...reviewerBase, recipientRole: "hr", recipient: null, ...fields }];
  const toEmployee = (fields) => (people.employeeUserId ? [{ ...ownerBase, recipientRole: "user", recipient: idOf(people.employeeUserId), ...fields }] : []);

  let out = [];
  if (event === "submitted") {
    const late = report.isLate ? " (late)" : "";
    out = toReviewer({ type: "DAR_SUBMITTED", title: "DAR to review", message: `${people.employeeName} submitted the DAR for ${day}${late}.` });
  } else if (event === "resubmitted") {
    out = toReviewer({ type: "DAR_RESUBMITTED", title: "DAR resubmitted", message: `${people.employeeName} resubmitted the DAR for ${day} after revision.` });
  } else if (event === "approved") {
    out = toEmployee({ type: "DAR_APPROVED", title: "DAR approved", message: `Your DAR for ${day} was approved.${withRemarks}` });
  } else if (event === "rejected") {
    out = toEmployee({ type: "DAR_REJECTED", title: "DAR rejected", message: `Your DAR for ${day} was rejected.${withRemarks}` });
  } else if (event === "revision") {
    out = toEmployee({ type: "DAR_REVISION_REQUESTED", title: "DAR needs changes", message: `Please revise your DAR for ${day}.${withRemarks}` });
  }
  return out.filter((item) => !item.recipient || item.recipient !== idOf(actorUserId));
};

export const notifyDarEvent = async (event, report, { actorUser = null, remarks = "" } = {}) => {
  try {
    const employee = await Employee.findById(idOf(report.employee))
      .select("employeeId personal.firstName personal.lastName user manager")
      .populate("user", "name")
      .populate({ path: "manager", select: "user employmentStatus" })
      .lean();
    const manager = employee?.manager && ["active", "probation"].includes(employee.manager.employmentStatus) ? employee.manager : null;
    const notifications = buildDarNotifications({
      event,
      report,
      people: { employeeUserId: idOf(employee?.user), employeeName: nameOf(employee), managerUserId: idOf(manager?.user) },
      actorUserId: actorUser?._id,
      remarks,
    });
    if (notifications.length) await notify(notifications);
  } catch (error) {
    logger.error(`DAR notification (${event}) failed`, { error: error });
  }
};
