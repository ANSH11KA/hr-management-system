import mongoose from "mongoose";
import { leaveDates, recordLockedChange } from "../../payroll/services/lockedChanges.js";
import { chainHasReviewer } from "../../employees/services/reviewerChain.js";

import LeaveRequest from "../models/LeaveRequest.js";

import Employee from "../../employees/models/Employee.js";
import { getSubordinateIds } from "../../employees/services/teamScope.js";
import { countWorkingDays, loadEmployeeCalendar } from "../../attendance/services/workCalendar.js";
import { todayStr } from "../../../shared/utils/time.js";
import { allocateRequest, getBalance, reverseAllocation } from "./leaveBalanceService.js";
import { notifyLeaveEvent } from "./leaveNotifications.js";
import { allocateDays, assertCanCancel } from "./leaveRules.js";
import { getLeaveTypes } from "./leaveTypeService.js";
import { getUserPermissionCodes } from "../../users/services/permissionService.js";
import User from "../../users/models/User.js";
import { assertCanDecideStage, buildStages, currentStageIndex, decideStage } from "./approvalChainRules.js";
import { loadApprovalChain } from "./approvalChainService.js";

// Business timezone: Asia/Kolkata.
const TIME_ZONE = "Asia/Kolkata";

// Convert a Date into YYYY-MM-DD in the business timezone.
const getLocalDateKey = (date) => {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);

  const values = Object.fromEntries(
    parts.map((part) => [part.type, part.value])
  );

  return `${values.year}-${values.month}-${values.day}`;
};


// Leave days in a request, from its calendar. Pure.
// Weekly offs and holidays don't count; a half day counts 0.5 (0 on a
// non-working day).
export const countLeaveDays = (calendar, startKey, endKey, dayType = "FullDay") => {
  if (dayType === "HalfDay") {
    if (startKey !== endKey) {
      throw new Error(
        "Half-day leave must have the same start and end date."
      );
    }
    return calendar.isWorkingDay(startKey) ? 0.5 : 0;
  }

  return countWorkingDays(calendar, startKey, endKey);
};

// Calculate working leave days for an employee's request, using their
// company's working days and holidays (attendance/services/workCalendar.js).
export const calculateWorkingLeaveDays = async (
  startDate,
  endDate,
  dayType,
  session,
  employeeId
) => {
  const startKey = getLocalDateKey(startDate);
  const endKey = getLocalDateKey(endDate);

  const employee = employeeId
    ? await Employee.findById(employeeId).select("company locationId").session(session || null).lean()
    : null;
  const calendar = await loadEmployeeCalendar(employee, {
    from: startKey,
    to: endKey,
    session: session || null,
  });

  return countLeaveDays(calendar, startKey, endKey, dayType);
};

// All active/probation employees reporting to a manager, including
// indirect reports (employees/services/teamScope.js).
export { getSubordinateIds };

// Who may approve or reject a leave request. Pure.
//   - nobody reviews their own leave (HR included);
//   - an HR applicant (applicantIsHr: can see everyone's leave) is reviewed
//     by their manager (directly or further up), or by another HR user
//     when nobody in their chain can review (applicantHasManager false: no
//     active manager, or only ones without leave.review, e.g. an
//     employee-role account); other HR users can't approve the leave of an
//     HR colleague whose chain has a reviewer;
//   - otherwise HR reviews anyone's;
//   - a manager reviews leave of their direct and indirect reports, so a
//     manager's own leave goes to their manager (or HR if they have none).
// reviewerRole: "hr" = reviews organisation-wide (reviewsLeaveOrgWide), else
// "manager". subordinateIds: the reviewer's direct and indirect reports.
export const assertCanReviewLeave = ({
  leaveEmployeeId,
  reviewerRole,
  reviewerEmployeeId = null,
  subordinateIds = [],
  applicantIsHr = false,
  applicantHasManager = false,
}) => {
  const forbid = (message) => {
    const error = new Error(message);
    error.statusCode = 403;
    throw error;
  };

  if (
    reviewerEmployeeId &&
    String(reviewerEmployeeId) === String(leaveEmployeeId)
  ) {
    forbid("You can't approve or reject your own leave.");
  }

  const inChain = subordinateIds.some((id) => String(id) === String(leaveEmployeeId));

  if (applicantIsHr && applicantHasManager) {
    if (inChain) return;
    forbid("An HR user's leave is approved by their manager.");
  }

  if (reviewerRole === "hr") return;

  if (
    reviewerRole === "manager" &&
    subordinateIds.some((id) => String(id) === String(leaveEmployeeId))
  ) {
    return;
  }

  forbid("You can only review leave requests from your reporting employees.");
};

const httpError = (statusCode, message, fields) =>
  Object.assign(new Error(message), { statusCode, ...(fields ? { fields } : {}) });

// The leave type a new request may use: an active LeaveType code.
// Returns { code, leaveType }.
export const resolveLeaveTypeForRequest = (value, types) => {
  const code = typeof value === "string" ? value.trim().toUpperCase() : "";
  const leaveType = types.get(code);
  if (!leaveType || leaveType.isActive === false) {
    throw httpError(400, "Select a valid leave type.", { leaveType: "Select a valid leave type." });
  }
  return { code, leaveType };
};

// What a request would cost now: working days, the balance, paid and LOP.
// Approval allocates against the balance at that time.
export const previewLeaveRequest = async ({ employeeId, leaveType, startDate, endDate, dayType }) => {
  const types = await getLeaveTypes();
  const { code, leaveType: type } = resolveLeaveTypeForRequest(leaveType, types);
  const requestedDays = await calculateWorkingLeaveDays(startDate, endDate, dayType, null, employeeId);
  const balance = type.paid ? await getBalance(employeeId, code) : 0;
  return { leaveType: code, paid: type.paid, requestedDays, balance, ...allocateDays({ leaveType: type, requestedDays, balance }) };
};

// Reviews leave at organisation level: may review leave (leave.review) and
// sees everyone's (leave.org.read). Seeing everyone's alone (a read-only
// role) is not reviewing: such a person's leave is routed like anyone's.
export const reviewsLeaveOrgWide = (permissions = []) => permissions.includes("leave.review") && permissions.includes("leave.org.read");

// Who the applicant is, for assertCanReviewLeave: an HR user (reviews
// leave organisation-wide) and whether someone in their manager chain can review
// leave (chainHasReviewer); if nobody can, it escalates to HR.
export const leaveApplicantContext = async (employeeId, session = null) => {
  const employee = await Employee.findById(employeeId).select("user").session(session).lean();
  const permissions = employee?.user ? await getUserPermissionCodes(employee.user) : [];
  const applicantIsHr = reviewsLeaveOrgWide(permissions);
  // Only an HR applicant's rule depends on the chain.
  const applicantHasManager = applicantIsHr ? await chainHasReviewer(employeeId, "leave.review", { session }) : false;
  return { applicantIsHr, applicantHasManager };
};

// The reviewer's reports, when the rule needs them: always for a manager;
// for an HR reviewer only when the applicant is an HR user with a manager.
const reviewerReports = async ({ reviewerRole, reviewerEmployeeId, context }) => {
  if (!reviewerEmployeeId) return [];
  if (reviewerRole === "manager" || (context.applicantIsHr && context.applicantHasManager)) {
    return getSubordinateIds(reviewerEmployeeId);
  }
  return [];
};

// Users a stage waits for (to list and notify): the applicant's manager or
// functional manager (active login), the role's active users, or nobody
// for HR (every HR user). Who may decide is checked live when they do.
export const stageApproverUsers = async (stage, applicant, session = null) => {
  if (!stage) return [];
  if (stage.kind === "role") {
    const users = await User.find({ roles: stage.role, isActive: { $ne: false } }).select("_id").session(session).lean();
    return users.map((user) => user._id);
  }
  const employeeId = stage.kind === "reporting_manager" ? applicant?.manager : stage.kind === "functional_manager" ? applicant?.functionalManager : null;
  if (!employeeId) return [];
  const manager = await Employee.findById(employeeId).select("user employmentStatus").session(session).lean();
  if (!manager?.user || !["active", "probation"].includes(manager.employmentStatus)) return [];
  const account = await User.findOne({ _id: manager.user, isActive: { $ne: false } }).select("_id").session(session).lean();
  return account ? [account._id] : [];
};

// Create an employee leave request.
export const createLeaveRequest = async ({
  employeeId,
  leaveType,
  startDate,
  endDate,
  reason,
  dayType,
  halfDaySession,
}) => {
  const types = await getLeaveTypes();
  const { code, leaveType: type } = resolveLeaveTypeForRequest(leaveType, types);

  const requestedDays = await calculateWorkingLeaveDays(
    startDate,
    endDate,
    dayType,
    null,
    employeeId
  );

  if (requestedDays <= 0) {
    throw httpError(400, "The selected dates do not contain any working leave days.");
  }

  if (type.maxDaysPerRequest && requestedDays > type.maxDaysPerRequest) {
    throw httpError(400, `${type.name} allows at most ${type.maxDaysPerRequest} days per request.`);
  }

  const overlappingLeave = await LeaveRequest.findOne({
    employee: employeeId,
    status: {
      $in: ["Pending", "Approved"],
    },
    startDate: { $lte: endDate },
    endDate: { $gte: startDate },
  });

  if (overlappingLeave) {
    throw httpError(409, "You already have a pending or approved leave for these dates.");
  }

  // The approval chain as configured now (none: the one-step review).
  const chain = await loadApprovalChain();
  let approvalStages = [];
  let currentApprovers = [];
  if (chain.length) {
    const applicant = await Employee.findById(employeeId).select("manager functionalManager").lean();
    approvalStages = buildStages(chain, { hasFunctionalManager: Boolean(applicant?.functionalManager) });
    if (approvalStages.length) currentApprovers = await stageApproverUsers(approvalStages[currentStageIndex(approvalStages)], applicant);
  }

  const leave = await LeaveRequest.create({
    employee: employeeId,
    leaveType: code,
    startDate,
    endDate,
    dayType,
    halfDaySession:
      dayType === "HalfDay" ? halfDaySession : null,
    reason,
    requestedDays,
    approvalStages,
    currentApprovers,
  });

  await notifyLeaveEvent("submitted", leave);
  return leave;
};

// Employee views their own leave requests.
export const getMyLeaves = async (employeeId) => {
  return LeaveRequest.find({
    employee: employeeId,
  })
    .populate("reviewedBy", "name email")
    .populate("allocatedBy", "name email")
    .sort({ createdAt: -1 });
};

// List leave requests using a controller-provided filter.
export const getLeaves = async (filter) => {
  return LeaveRequest.find(filter)
    .populate({
      path: "employee",
      select:
        "employeeId department designation personal user manager employmentStatus",
      populate: {
        path: "user",
        select: "name email",
      },
    })
    .populate("reviewedBy", "name email")
    .populate("allocatedBy", "name email")
    .sort({ createdAt: -1 })
    .limit(200);
};

// Allocate an approved request against today's balance (one transaction
// with the status change).
const allocateApproved = async (leave, { userId, session, description = "" }) => {
  const requestedDays = await calculateWorkingLeaveDays(
    leave.startDate,
    leave.endDate,
    leave.dayType || "FullDay",
    session,
    leave.employee
  );
  if (requestedDays <= 0) {
    throw httpError(400, "This leave request contains no working leave days.");
  }
  const types = await getLeaveTypes(session);
  return allocateRequest(leave, { requestedDays, types, userId, session, description });
};

// Approve or reject a leave request.
// Approval and balance allocation remain in one MongoDB transaction.
export const decideLeave = async ({
  id,
  status,
  reviewNote,
  userId,
  reviewerRole,
  managerEmployeeId = null,
  // The reviewer's own Employee id (HR may have one too): blocks
  // approving one's own leave.
  reviewerEmployeeId = null,
}) => {
  const session = await mongoose.startSession();

  let updatedLeave;
  // With a chain: { outcome, next } of the stage decided.
  let staged = null;

  try {
    await session.withTransaction(async () => {
      staged = null;
      const leave = await LeaveRequest.findById(id).session(session);

      if (!leave) throw httpError(404, "Leave request not found.");

      if (reviewerRole === "manager" && !managerEmployeeId) {
        throw httpError(403, "Manager employee profile is required.");
      }

      // With an approval chain: level by level.
      if (leave.approvalStages?.length) {
        staged = await decideStagedLeave(leave, { status, reviewNote, userId, reviewerRole, reviewerEmployeeId: reviewerEmployeeId ?? managerEmployeeId, session });
        updatedLeave = leave;
        return;
      }

      const context = await leaveApplicantContext(leave.employee, session);
      const reviewer = reviewerEmployeeId ?? managerEmployeeId;
      assertCanReviewLeave({
        leaveEmployeeId: leave.employee,
        reviewerRole,
        reviewerEmployeeId: reviewer,
        subordinateIds: await reviewerReports({ reviewerRole, reviewerEmployeeId: reviewer, context }),
        ...context,
      });

      if (leave.status !== "Pending") {
        throw httpError(409, "Only pending leave requests can be reviewed.");
      }

      if (status === "Approved") {
        await allocateApproved(leave, { userId, session });
      }

      leave.status = status;
      leave.reviewedBy = userId;
      leave.reviewedAt = new Date();
      leave.reviewNote = reviewNote;

      leave.reviewHistory.push({
        reviewer: userId,
        reviewerRole,
        status,
        note: reviewNote,
        reviewedAt: leave.reviewedAt,
        isOverride: false,
      });

      await leave.save({ session });
      if (status === "Approved") {
        await recordLockedChange({ employee: leave.employee, dates: leaveDates(leave), source: "leave_approval", sourceId: leave._id, reason: "Leave approved", by: userId }, session);
      }

      updatedLeave = leave;
    });
  } finally {
    await session.endSession();
  }

  if (staged && !staged.outcome) {
    await notifyLeaveEvent("stage_approved", updatedLeave, { actorUserId: userId });
  } else {
    await notifyLeaveEvent(status === "Approved" ? "approved" : "rejected", updatedLeave, { actorUserId: userId });
  }
  return updatedLeave;
};

// One stage of a request with an approval chain (approvalChainRules.js).
// Approving the last stage allocates the leave; rejecting any stage ends
// it. In decideLeave's transaction.
const decideStagedLeave = async (leave, { status, reviewNote, userId, reviewerRole, reviewerEmployeeId, session }) => {
  if (leave.status !== "Pending") throw httpError(409, "Only pending leave requests can be reviewed.");
  const index = currentStageIndex(leave.approvalStages);
  if (index < 0) throw httpError(409, "This request has no stage waiting for a decision.");
  const stage = leave.approvalStages[index];

  // One at a time: this runs inside a transaction.
  const applicant = await Employee.findById(leave.employee).select("manager functionalManager").session(session).lean();
  const context = await leaveApplicantContext(leave.employee, session);
  const reviewerUser = await User.findById(userId).select("roles").session(session).lean();
  const needsReports = stage.kind === "reporting_manager" && reviewerEmployeeId;
  const how = assertCanDecideStage({
    stage,
    reviewer: {
      employeeId: reviewerEmployeeId,
      isHr: reviewerRole === "hr",
      roleIds: reviewerUser?.roles || [],
      subordinateIds: needsReports ? await getSubordinateIds(reviewerEmployeeId) : [],
    },
    applicant: {
      employeeId: leave.employee,
      functionalManagerId: applicant?.functionalManager || null,
      isHr: context.applicantIsHr,
      hasManager: context.applicantHasManager,
    },
  });

  const at = new Date();
  const result = decideStage(
    leave.approvalStages.map((item) => (item.toObject ? item.toObject() : item)),
    { status, userId, note: reviewNote, at, viaFallback: how === "hr_fallback" }
  );

  if (result.outcome === "Approved") await allocateApproved(leave, { userId, session });

  leave.approvalStages = result.stages;
  leave.reviewHistory.push({
    reviewer: userId,
    reviewerRole: reviewerRole === "hr" ? "hr" : "manager",
    status,
    note: reviewNote,
    reviewedAt: at,
    isOverride: false,
    stageLabel: stage.label,
    viaFallback: how === "hr_fallback",
  });

  if (result.outcome) {
    leave.status = result.outcome;
    leave.reviewedBy = userId;
    leave.reviewedAt = at;
    leave.reviewNote = reviewNote;
    leave.currentApprovers = [];
  } else {
    leave.currentApprovers = await stageApproverUsers(result.stages[result.next], applicant, session);
  }
  await leave.save({ session });
  if (result.outcome === "Approved") {
    await recordLockedChange({ employee: leave.employee, dates: leaveDates(leave), source: "leave_approval", sourceId: leave._id, reason: "Leave approved", by: userId }, session);
  }
  return result;
};

// HR overrides an already approved or rejected leave decision.
export const overrideLeaveDecision = async ({
  id,
  status,
  reason,
  userId,
  reviewerRole,
  reviewerEmployeeId = null,
}) => {
  if (reviewerRole !== "hr") {
    throw httpError(403, "Only HR can override leave decisions.");
  }

  if (!["Approved", "Rejected"].includes(status)) {
    throw httpError(400, "Status must be Approved or Rejected.");
  }

  if (
    typeof reason !== "string" ||
    !reason.trim() ||
    reason.trim().length > 1000
  ) {
    throw httpError(400, "A valid override reason of at most 1000 characters is required.");
  }

  const session = await mongoose.startSession();

  let updatedLeave;

  try {
    await session.withTransaction(async () => {
      const leave = await LeaveRequest.findById(id).session(session);

      if (!leave) throw httpError(404, "Leave request not found.");

      // The same rule as approving: an HR colleague with a manager is
      // overridden only through that manager chain.
      const context = await leaveApplicantContext(leave.employee, session);
      assertCanReviewLeave({
        leaveEmployeeId: leave.employee,
        reviewerRole,
        reviewerEmployeeId,
        subordinateIds: await reviewerReports({ reviewerRole, reviewerEmployeeId, context }),
        ...context,
      });

      if (!["Approved", "Rejected"].includes(leave.status)) {
        throw httpError(409, "Only approved or rejected leave requests can be overridden.");
      }

      if (leave.status === status) {
        throw httpError(409, `This leave request is already ${status.toLowerCase()}.`);
      }

      // APPROVED -> REJECTED: reverse the allocation, restore the balance.
      if (leave.status === "Approved") {
        await reverseAllocation(leave, { userId, session, description: "Allocation reversed by HR override." });
      }

      // REJECTED -> APPROVED: allocate against the current balance.
      if (leave.status === "Rejected") {
        if (!["Pending", "Reversed"].includes(leave.allocationStatus)) {
          throw httpError(409, "The rejected leave request has an invalid allocation state.");
        }
        await allocateApproved(leave, { userId, session, description: "Approved by HR override." });
      }

      // Record the HR override in the leave history.
      leave.status = status;
      leave.reviewedBy = userId;
      leave.reviewedAt = new Date();
      leave.reviewNote = reason.trim();

      leave.reviewHistory.push({
        reviewer: userId,
        reviewerRole: "hr",
        status,
        note: reason.trim(),
        reviewedAt: leave.reviewedAt,
        isOverride: true,
      });

      await leave.save({ session });
      await recordLockedChange({ employee: leave.employee, dates: leaveDates(leave), source: "leave_override", sourceId: leave._id, reason: `Leave ${status.toLowerCase()} by HR: ${reason.trim()}`, by: userId }, session);

      updatedLeave = leave;
    });
  } finally {
    await session.endSession();
  }

  await notifyLeaveEvent(status === "Approved" ? "approved" : "rejected", updatedLeave, { actorUserId: userId, override: true });
  return updatedLeave;
};

// Employee cancels their own leave: a pending request, or an approved one
// that hasn't started (its allocation is reversed, the paid days return to
// the balance).
export const cancelLeaveRequest = async (id, employeeId, userId = null) => {
  const session = await mongoose.startSession();
  let leave;
  let wasApproved = false;
  try {
    await session.withTransaction(async () => {
      leave = await LeaveRequest.findOne({ _id: id, employee: employeeId }).session(session);
      if (!leave) throw httpError(404, "Leave request not found.");

      assertCanCancel(leave, todayStr());
      wasApproved = leave.status === "Approved";

      if (wasApproved) {
        await reverseAllocation(leave, { userId, session, description: "Approved leave cancelled by the employee before it started." });
      }

      leave.status = "Cancelled";
      leave.cancelledAt = new Date();
      leave.cancelledBy = userId;
      await leave.save({ session });
    });
  } finally {
    await session.endSession();
  }

  await notifyLeaveEvent("cancelled", leave, { actorUserId: userId, wasApproved });
  return leave;
};
