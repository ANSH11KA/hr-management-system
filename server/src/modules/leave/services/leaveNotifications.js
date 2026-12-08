// Leave notifications (docs/LEAVE_POLICY.md: to applicant and approver).
//   submitted  -> the approver: the applicant's manager, or every HR user
//                 when there is none; with an approval chain, the users
//                 the first level waits for (HR when none)
//   stage_approved (approval chain, more levels to go) -> the next
//                 level's approvers (HR when none) and the applicant
//   approved / rejected (also by HR override) -> the applicant
//   cancelled  -> the approver (whoever approved it, if it was approved)
//                 and the applicant
// Nobody is notified about their own action. Delivery never fails the
// request that caused it.

import Employee from "../../employees/models/Employee.js";
import User from "../../users/models/User.js";
import Notification from "../../notifications/models/Notification.js";
import { notify } from "../../notifications/services/notify.js";
import { dateKeyOf, roundDays } from "./leaveRules.js";
import { getLeaveTypes } from "./leaveTypeService.js";
import { typeCodeOf } from "./leaveTypeRules.js";
import { logger } from "../../../shared/utils/logger.js";

const fmtDate = (date) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

const span = (start, end) => (start === end ? fmtDate(start) : `${fmtDate(start)} to ${fmtDate(end)}`);

const daysText = (days) => `${roundDays(days)} day${roundDays(days) === 1 ? "" : "s"}`;

const idOf = (value) => (value ? String(value._id || value) : null);

// Pure. Returns Notification documents to insert.
//   event        submitted | approved | rejected | cancelled
//   leave        the request (after the change)
//   typeName     the leave type's name
//   applicant    { userId, name, employeeId (Employee _id) }
//   approverUserId  the manager's user, or null for HR
//   actorUserId  who did it (not notified)
//   override     HR overrode the decision
//   wasApproved  a cancelled request had been approved
export const buildLeaveNotifications = ({ event, leave, typeName, applicant, approverUserId = null, actorUserId = null, override = false, wasApproved = false }) => {
  const start = dateKeyOf(leave.startDate);
  const end = dateKeyOf(leave.endDate);
  const when = `${typeName} ${span(start, end)}`;
  const base = {
    link: "/leaves",
    leaveRequest: leave._id,
    employee: applicant.employeeId,
    data: { employeeName: applicant.name || "", leaveType: typeName, startDate: start, endDate: end },
  };
  const toUser = (userId, fields) => ({ ...base, recipientRole: "user", recipient: userId, ...fields });
  const toHr = (fields) => ({ ...base, recipientRole: "hr", recipient: null, ...fields });
  const toApprover = (fields) => (approverUserId ? toUser(approverUserId, fields) : toHr(fields));

  // With an approval chain: the users the current level waits for, or HR.
  const stages = leave.approvalStages || [];
  const staged = stages.length > 0;
  const current = stages.find((stage) => stage.status === "Pending");
  const toCurrentApprovers = (fields) => {
    const users = (leave.currentApprovers || []).map(idOf).filter(Boolean);
    return users.length ? users.map((userId) => toUser(userId, fields)) : [toHr(fields)];
  };
  const levelText = current ? ` (${current.label || "next level"})` : "";

  const out = [];
  if (event === "submitted") {
    const fields = { type: "LEAVE_SUBMITTED", title: "Leave request to review", message: `${applicant.name} applied for ${when} (${daysText(leave.requestedDays)}).${staged ? ` Waiting for your review${levelText}.` : ""}` };
    if (staged) out.push(...toCurrentApprovers(fields));
    else out.push(toApprover(fields));
  } else if (event === "stage_approved") {
    const decided = [...stages].reverse().find((stage) => stage.status === "Approved");
    const by = decided?.label || "A reviewer";
    out.push(...toCurrentApprovers({ type: "LEAVE_SUBMITTED", title: "Leave request to review", message: `${applicant.name}'s ${when} (${daysText(leave.requestedDays)}) was approved by ${by} and is waiting for your review${levelText}.` }));
    out.push(toUser(applicant.userId, { type: "LEAVE_STAGE_APPROVED", title: "Leave approved at one level", message: `Your ${when} was approved by ${by}.${current ? ` Next: ${current.label || "the next level"}.` : ""}` }));
  } else if (event === "approved") {
    const lop = roundDays(leave.unpaidDays);
    const split = lop > 0 ? ` ${daysText(leave.paidDays)} paid, ${daysText(lop)} loss of pay.` : "";
    out.push(toUser(applicant.userId, { type: "LEAVE_APPROVED", title: override ? "Leave approved by HR" : "Leave approved", message: `Your ${when} was approved.${split}` }));
  } else if (event === "rejected") {
    const note = leave.reviewNote ? ` Note: ${leave.reviewNote}` : "";
    out.push(toUser(applicant.userId, { type: "LEAVE_REJECTED", title: override ? "Leave rejected by HR" : "Leave rejected", message: `Your ${when} was rejected.${note}` }));
  } else if (event === "cancelled") {
    const fields = { type: "LEAVE_CANCELLED", title: "Leave cancelled", message: `${applicant.name} cancelled ${wasApproved ? "approved" : "pending"} ${when}.` };
    const restored = wasApproved && roundDays(leave.paidDays) > 0 ? ` ${daysText(leave.paidDays)} returned to the balance.` : "";
    if (wasApproved && leave.reviewedBy) out.push(toUser(idOf(leave.reviewedBy), fields));
    else if (staged) out.push(...toCurrentApprovers(fields));
    else out.push(toApprover(fields));
    out.push(toUser(applicant.userId, { type: "LEAVE_CANCELLED", title: "Leave cancelled", message: `You cancelled ${when}.${restored}` }));
  }

  return out.filter((item) => item.recipientRole === "hr" || (item.recipient && String(item.recipient) !== String(actorUserId || "")));
};

const nameOf = (employee) =>
  [employee?.personal?.firstName, employee?.personal?.lastName].filter(Boolean).join(" ") || employee?.user?.name || employee?.employeeId || "An employee";

export const notifyLeaveEvent = async (event, leave, options = {}) => {
  try {
    if (!leave) return;
    const employee = await Employee.findById(leave.employee)
      .select("employeeId personal.firstName personal.lastName user manager")
      .populate("user", "name")
      .lean();
    if (!employee) return;
    const manager = employee.manager ? await Employee.findById(employee.manager).select("user").lean() : null;
    const approver = manager?.user ? await User.findOne({ _id: manager.user, isActive: { $ne: false } }).select("_id").lean() : null;
    const types = await getLeaveTypes();
    const notifications = buildLeaveNotifications({
      event,
      leave,
      typeName: types.get(typeCodeOf(leave.leaveType))?.name || leave.leaveType,
      applicant: { userId: idOf(employee.user), name: nameOf(employee), employeeId: employee._id },
      approverUserId: approver?._id || null,
      ...options,
    });
    if (notifications.length) await notify(notifications);
  } catch (error) {
    logger.error(`Leave notification (${event}) failed`, { error: error });
  }
};

// HR notifications for comp-off days now worth less than credited (the
// comp-off job never debits them). Pure.
//   lowered        [{ attendance, employee, date, worth, credited }]
//   employeesById  Map(employeeId -> employee)
//   alreadySent    Set("attendanceId|worth")
export const buildCompOffMismatchNotifications = (lowered = [], employeesById = new Map(), alreadySent = new Set()) =>
  lowered
    .filter((item) => !alreadySent.has(`${item.attendance}|${item.worth}`))
    .map((item) => {
      const employee = employeesById.get(String(item.employee));
      const name = nameOf(employee);
      return {
        recipientRole: "hr",
        recipient: null,
        type: "COMP_OFF_MISMATCH",
        title: "Comp-off to review",
        message: `${name}'s ${fmtDate(item.date)} was corrected and is now worth ${roundDays(item.worth)} day(s) of comp-off, but ${roundDays(item.credited)} was credited. Adjust the CL balance if needed.`,
        link: "/leave-balances",
        employee: item.employee,
        attendance: item.attendance,
        data: {
          employeeName: name,
          employeeCode: employee?.employeeId || "",
          attendanceDate: item.date,
          compOffWorth: roundDays(item.worth),
          compOffCredited: roundDays(item.credited),
        },
      };
    });

// Send them, skipping days already notified at this worth.
export const notifyCompOffMismatches = async (lowered, employeesById) => {
  if (!lowered.length) return 0;
  try {
    const existing = await Notification.find({ type: "COMP_OFF_MISMATCH", attendance: { $in: lowered.map((item) => item.attendance) } })
      .select("attendance data.compOffWorth")
      .lean();
    const sent = new Set(existing.map((item) => `${item.attendance}|${item.data?.compOffWorth}`));
    const notifications = buildCompOffMismatchNotifications(lowered, employeesById, sent);
    if (notifications.length) await notify(notifications, { ordered: false });
    return notifications.length;
  } catch (error) {
    logger.error("Comp-off mismatch notification failed", { error: error });
    return 0;
  }
};
