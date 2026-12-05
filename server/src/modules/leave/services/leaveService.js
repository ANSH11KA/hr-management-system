
import mongoose from "mongoose";

import LeaveRequest from "../models/LeaveRequest.js";
import LeaveBalance from "../models/LeaveBalance.js";
import LeaveTransaction from "../models/LeaveTransaction.js";

import Employee from "../../employees/models/Employee.js";
import { countWorkingDays, loadEmployeeCalendar } from "../../attendance/services/workCalendar.js";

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

// Get all active/probation employees reporting to a manager,
// including indirect reports.
export const getSubordinateIds = async (managerId) => {
  const visited = new Set([String(managerId)]);
  const subordinateIds = [];

  let currentLevel = [managerId];

  while (currentLevel.length) {
    const employees = await Employee.find({
      manager: { $in: currentLevel },
      employmentStatus: {
        $in: ["active", "probation"],
      },
    }).select("_id");

    const nextLevel = [];

    for (const employee of employees) {
      const id = String(employee._id);

      if (!visited.has(id)) {
        visited.add(id);
        subordinateIds.push(employee._id);
        nextLevel.push(employee._id);
      }
    }

    currentLevel = nextLevel;
  }

  return subordinateIds;
};

// Who may approve or reject a leave request. Pure.
//   - nobody reviews their own leave (HR included);
//   - HR reviews anyone's;
//   - a manager reviews leave of their direct and indirect reports, so a
//     manager's own leave goes to their manager (or HR if they have none).
export const assertCanReviewLeave = ({
  leaveEmployeeId,
  reviewerRole,
  reviewerEmployeeId = null,
  subordinateIds = [],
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

  if (reviewerRole === "hr") return;

  if (
    reviewerRole === "manager" &&
    subordinateIds.some((id) => String(id) === String(leaveEmployeeId))
  ) {
    return;
  }

  forbid("You can only review leave requests from your reporting employees.");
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
  const requestedDays = await calculateWorkingLeaveDays(
    startDate,
    endDate,
    dayType,
    null,
    employeeId
  );

  if (requestedDays <= 0) {
    const error = new Error(
      "The selected dates do not contain any working leave days."
    );
    error.statusCode = 400;
    throw error;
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
    const error = new Error(
      "You already have a pending or approved leave for these dates."
    );
    error.statusCode = 409;
    throw error;
  }

  return LeaveRequest.create({
    employee: employeeId,
    leaveType,
    startDate,
    endDate,
    dayType,
    halfDaySession:
      dayType === "HalfDay" ? halfDaySession : null,
    reason,
    requestedDays,
  });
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

  try {
    await session.withTransaction(async () => {
      const leave = await LeaveRequest.findById(id).session(
        session
      );

      if (!leave) {
        const error = new Error("Leave request not found.");
        error.statusCode = 404;
        throw error;
      }

      if (reviewerRole === "manager" && !managerEmployeeId) {
        const error = new Error(
          "Manager employee profile is required."
        );
        error.statusCode = 403;
        throw error;
      }

      assertCanReviewLeave({
        leaveEmployeeId: leave.employee,
        reviewerRole,
        reviewerEmployeeId: reviewerEmployeeId ?? managerEmployeeId,
        subordinateIds:
          reviewerRole === "manager"
            ? await getSubordinateIds(managerEmployeeId)
            : [],
      });

      if (leave.status !== "Pending") {
        const error = new Error(
          "Only pending leave requests can be reviewed."
        );
        error.statusCode = 409;
        throw error;
      }

      if (status === "Approved") {
        const requestedDays =
          await calculateWorkingLeaveDays(
            leave.startDate,
            leave.endDate,
            leave.dayType || "FullDay",
            session,
            leave.employee
          );

        if (requestedDays <= 0) {
          const error = new Error(
            "This leave request contains no working leave days."
          );
          error.statusCode = 400;
          throw error;
        }

        // Ensure that every employee has a balance record.
        await LeaveBalance.findOneAndUpdate(
          { employee: leave.employee },
          {
            $setOnInsert: {
              employee: leave.employee,
              openingBalance: 0,
              totalCredited: 0,
              totalPaidUsed: 0,
              totalUnpaid: 0,
              availableBalance: 0,
            },
          },
          {
            upsert: true,
            new: true,
            setDefaultsOnInsert: true,
            session,
          }
        );

        const balance = await LeaveBalance.findOne({
          employee: leave.employee,
        }).session(session);

        if (!balance) {
          throw new Error(
            "Unable to initialize employee leave balance."
          );
        }

        // Explicit Unpaid requests do not consume earned leave.
        // Other leave types use the combined earned balance.
        const paidDays =
          leave.leaveType === "Unpaid"
            ? 0
            : Math.min(
                balance.availableBalance,
                requestedDays
              );

        const unpaidDays = Number(
          (requestedDays - paidDays).toFixed(2)
        );

        const balanceBefore = balance.availableBalance;

        const balanceAfter = Number(
          (balanceBefore - paidDays).toFixed(2)
        );

        // Update balance atomically inside the transaction.
        const updatedBalance =
          await LeaveBalance.findOneAndUpdate(
            {
              _id: balance._id,
              availableBalance: {
                $gte: paidDays,
              },
            },
            {
              $inc: {
                availableBalance: -paidDays,
                totalPaidUsed: paidDays,
                totalUnpaid: unpaidDays,
              },
            },
            {
              new: true,
              session,
            }
          );

        if (!updatedBalance) {
          throw new Error(
            "Leave balance changed during approval. Please try again."
          );
        }

                const allocationVersion =
          Number(leave.allocationVersion || 0);

        const allocationKey =
          allocationVersion === 0
            ? `leave:${leave._id}`
            : `leave:${leave._id}:allocation:${allocationVersion}`;

        // Record paid-leave transaction.
        if (paidDays > 0) {
          await LeaveTransaction.create(
            [
              {
                employee: leave.employee,
                leaveRequest: leave._id,
                type: "PAID_LEAVE",
                direction: "DEBIT",
                days: paidDays,
                balanceChange: -paidDays,
                balanceBefore,
                balanceAfter,
                idempotencyKey: `${allocationKey}:paid`,
                description:
                  "Earned leave used for approved leave request.",
                createdBy: userId,
              },
            ],
            { session }
          );
        }

        // Record unpaid days separately.
        if (unpaidDays > 0) {
          await LeaveTransaction.create(
            [
              {
                employee: leave.employee,
                leaveRequest: leave._id,
                type: "UNPAID_LEAVE",
                direction: "INFO",
                days: unpaidDays,
                balanceChange: 0,
                balanceBefore: balanceAfter,
                balanceAfter,
               idempotencyKey: `${allocationKey}:unpaid`,
                description:
                  "Unpaid portion of approved leave request.",
                createdBy: userId,
              },
            ],
            { session }
          );
        }

        leave.requestedDays = requestedDays;
        leave.paidDays = paidDays;
        leave.unpaidDays = unpaidDays;
        leave.allocationVersion = allocationVersion;
        leave.allocationStatus = "Allocated";
        leave.allocatedAt = new Date();
        leave.allocatedBy = userId;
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

      updatedLeave = leave;
    });

    return updatedLeave;
  } finally {
    await session.endSession();
  }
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
    const error = new Error(
      "Only HR can override leave decisions."
    );
    error.statusCode = 403;
    throw error;
  }

  if (!["Approved", "Rejected"].includes(status)) {
    const error = new Error(
      "Status must be Approved or Rejected."
    );
    error.statusCode = 400;
    throw error;
  }

  if (
    typeof reason !== "string" ||
    !reason.trim() ||
    reason.trim().length > 1000
  ) {
    const error = new Error(
      "A valid override reason of at most 1000 characters is required."
    );
    error.statusCode = 400;
    throw error;
  }

  const roundDays = (value) =>
    Number(Number(value || 0).toFixed(2));

  const session = await mongoose.startSession();

  let updatedLeave;

  try {
    await session.withTransaction(async () => {
      const leave = await LeaveRequest.findById(id).session(
        session
      );

      if (!leave) {
        const error = new Error("Leave request not found.");
        error.statusCode = 404;
        throw error;
      }

      assertCanReviewLeave({
        leaveEmployeeId: leave.employee,
        reviewerRole,
        reviewerEmployeeId,
      });

      if (!["Approved", "Rejected"].includes(leave.status)) {
        const error = new Error(
          "Only approved or rejected leave requests can be overridden."
        );
        error.statusCode = 409;
        throw error;
      }

      if (leave.status === status) {
        const error = new Error(
          `This leave request is already ${status.toLowerCase()}.`
        );
        error.statusCode = 409;
        throw error;
      }

      const currentAllocationVersion = Number(
        leave.allocationVersion || 0
      );

      // APPROVED -> REJECTED
      // Reverse the original allocation and restore the balance.
      if (
        leave.status === "Approved" &&
        status === "Rejected"
      ) {
        if (leave.allocationStatus !== "Allocated") {
          const error = new Error(
            "The approved leave request does not have an active allocation."
          );
          error.statusCode = 409;
          throw error;
        }

        const paidDays = roundDays(leave.paidDays);
        const unpaidDays = roundDays(leave.unpaidDays);

        if (paidDays < 0 || unpaidDays < 0) {
          throw new Error(
            "Invalid leave allocation values. Override was stopped."
          );
        }

        const allocationKey =
          currentAllocationVersion === 0
            ? `leave:${leave._id}`
            : `leave:${leave._id}:allocation:${currentAllocationVersion}`;

        const balance = await LeaveBalance.findOne({
          employee: leave.employee,
        }).session(session);

        if (!balance) {
          throw new Error(
            "Employee leave balance was not found. Override was stopped."
          );
        }

        let originalPaidTransaction = null;
        let originalUnpaidTransaction = null;

        // Find and verify the original paid-leave transaction.
        if (paidDays > 0) {
          originalPaidTransaction =
            await LeaveTransaction.findOne({
              leaveRequest: leave._id,
              type: "PAID_LEAVE",
              idempotencyKey: `${allocationKey}:paid`,
            }).session(session);

          if (
            !originalPaidTransaction ||
            roundDays(originalPaidTransaction.days) !== paidDays
          ) {
            throw new Error(
              "Original paid-leave transaction is missing or does not match the allocation. Override was stopped."
            );
          }

          const existingReversal =
            await LeaveTransaction.findOne({
              originalTransaction: originalPaidTransaction._id,
              type: "REVERSAL",
            }).session(session);

          if (existingReversal) {
            const error = new Error(
              "The original paid-leave allocation has already been reversed."
            );
            error.statusCode = 409;
            throw error;
          }
        }

        // Find and verify the original unpaid-leave transaction.
        if (unpaidDays > 0) {
          originalUnpaidTransaction =
            await LeaveTransaction.findOne({
              leaveRequest: leave._id,
              type: "UNPAID_LEAVE",
              idempotencyKey: `${allocationKey}:unpaid`,
            }).session(session);

          if (
            !originalUnpaidTransaction ||
            roundDays(originalUnpaidTransaction.days) !== unpaidDays
          ) {
            throw new Error(
              "Original unpaid-leave transaction is missing or does not match the allocation. Override was stopped."
            );
          }

          const existingReversal =
            await LeaveTransaction.findOne({
              originalTransaction: originalUnpaidTransaction._id,
              type: "REVERSAL",
            }).session(session);

          if (existingReversal) {
            const error = new Error(
              "The original unpaid-leave allocation has already been reversed."
            );
            error.statusCode = 409;
            throw error;
          }
        }

        // Prevent negative usage counters.
        if (
          roundDays(balance.totalPaidUsed) < paidDays ||
          roundDays(balance.totalUnpaid) < unpaidDays
        ) {
          throw new Error(
            "Leave balance usage counters do not match the original allocation. Override was stopped."
          );
        }

        const balanceBefore = roundDays(
          balance.availableBalance
        );

        const balanceAfter = roundDays(
          balanceBefore + paidDays
        );

        // Restore paid leave and reverse usage counters atomically.
        const updatedBalance =
          await LeaveBalance.findOneAndUpdate(
            {
              _id: balance._id,
              totalPaidUsed: { $gte: paidDays },
              totalUnpaid: { $gte: unpaidDays },
            },
            {
              $inc: {
                availableBalance: paidDays,
                totalPaidUsed: -paidDays,
                totalUnpaid: -unpaidDays,
              },
            },
            {
              new: true,
              session,
            }
          );

        if (!updatedBalance) {
          throw new Error(
            "Leave balance changed during override. Please try again."
          );
        }

        // Create a linked paid-leave reversal.
        if (originalPaidTransaction) {
          await LeaveTransaction.create(
            [
              {
                employee: leave.employee,
                leaveRequest: leave._id,
                originalTransaction:
                  originalPaidTransaction._id,
                type: "REVERSAL",
                direction: "CREDIT",
                days: paidDays,
                balanceChange: paidDays,
                balanceBefore,
                balanceAfter,
                idempotencyKey:
                  `leave:${leave._id}:reversal:${currentAllocationVersion}:paid:${originalPaidTransaction._id}`,
                description:
                  "Paid-leave allocation reversed by HR.",
                createdBy: userId,
              },
            ],
            { session }
          );
        }

        // Create a linked unpaid-leave reversal.
        if (originalUnpaidTransaction) {
          await LeaveTransaction.create(
            [
              {
                employee: leave.employee,
                leaveRequest: leave._id,
                originalTransaction:
                  originalUnpaidTransaction._id,
                type: "REVERSAL",
                direction: "INFO",
                days: unpaidDays,
                balanceChange: 0,
                balanceBefore: balanceAfter,
                balanceAfter,
                idempotencyKey:
                  `leave:${leave._id}:reversal:${currentAllocationVersion}:unpaid:${originalUnpaidTransaction._id}`,
                description:
                  "Unpaid-leave allocation reversed by HR.",
                createdBy: userId,
              },
            ],
            { session }
          );
        }

        // Preserve the original allocation values for audit.
        // Increment the version for the next approval cycle.
        leave.allocationVersion =
          currentAllocationVersion + 1;

        leave.allocationStatus = "Reversed";
      }

      // REJECTED -> APPROVED
      // Recalculate and allocate using the current available balance.
      if (
        leave.status === "Rejected" &&
        status === "Approved"
      ) {
        if (
          !["Pending", "Reversed"].includes(
            leave.allocationStatus
          )
        ) {
          const error = new Error(
            "The rejected leave request has an invalid allocation state."
          );
          error.statusCode = 409;
          throw error;
        }

        const requestedDays =
          await calculateWorkingLeaveDays(
            leave.startDate,
            leave.endDate,
            leave.dayType || "FullDay",
            session,
            leave.employee
          );

        if (requestedDays <= 0) {
          const error = new Error(
            "This leave request contains no working leave days."
          );
          error.statusCode = 400;
          throw error;
        }

        // Ensure that the employee has a balance record.
        await LeaveBalance.findOneAndUpdate(
          { employee: leave.employee },
          {
            $setOnInsert: {
              employee: leave.employee,
              openingBalance: 0,
              totalCredited: 0,
              totalPaidUsed: 0,
              totalUnpaid: 0,
              availableBalance: 0,
            },
          },
          {
            upsert: true,
            new: true,
            setDefaultsOnInsert: true,
            session,
          }
        );

        const balance = await LeaveBalance.findOne({
          employee: leave.employee,
        }).session(session);

        if (!balance) {
          throw new Error(
            "Unable to initialize employee leave balance."
          );
        }

        const paidDays =
          leave.leaveType === "Unpaid"
            ? 0
            : Math.min(
                roundDays(balance.availableBalance),
                requestedDays
              );

        const unpaidDays = roundDays(
          requestedDays - paidDays
        );

        const balanceBefore = roundDays(
          balance.availableBalance
        );

        const balanceAfter = roundDays(
          balanceBefore - paidDays
        );

        const updatedBalance =
          await LeaveBalance.findOneAndUpdate(
            {
              _id: balance._id,
              availableBalance: {
                $gte: paidDays,
              },
            },
            {
              $inc: {
                availableBalance: -paidDays,
                totalPaidUsed: paidDays,
                totalUnpaid: unpaidDays,
              },
            },
            {
              new: true,
              session,
            }
          );

        if (!updatedBalance) {
          throw new Error(
            "Leave balance changed during reapproval. Please try again."
          );
        }

        const allocationKey =
          currentAllocationVersion === 0
            ? `leave:${leave._id}`
            : `leave:${leave._id}:allocation:${currentAllocationVersion}`;

        // Record the new paid-leave allocation.
        if (paidDays > 0) {
          await LeaveTransaction.create(
            [
              {
                employee: leave.employee,
                leaveRequest: leave._id,
                type: "PAID_LEAVE",
                direction: "DEBIT",
                days: paidDays,
                balanceChange: -paidDays,
                balanceBefore,
                balanceAfter,
                idempotencyKey: `${allocationKey}:paid`,
                description:
                  "Earned leave used for HR-overridden approved leave request.",
                createdBy: userId,
              },
            ],
            { session }
          );
        }

        // Record the new unpaid portion.
        if (unpaidDays > 0) {
          await LeaveTransaction.create(
            [
              {
                employee: leave.employee,
                leaveRequest: leave._id,
                type: "UNPAID_LEAVE",
                direction: "INFO",
                days: unpaidDays,
                balanceChange: 0,
                balanceBefore: balanceAfter,
                balanceAfter,
                idempotencyKey: `${allocationKey}:unpaid`,
                description:
                  "Unpaid portion of HR-overridden approved leave request.",
                createdBy: userId,
              },
            ],
            { session }
          );
        }

        leave.requestedDays = requestedDays;
        leave.paidDays = paidDays;
        leave.unpaidDays = unpaidDays;
        leave.allocationVersion =
          currentAllocationVersion;
        leave.allocationStatus = "Allocated";
        leave.allocatedAt = new Date();
        leave.allocatedBy = userId;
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

      updatedLeave = leave;
    });

    return updatedLeave;
  } finally {
    await session.endSession();
  }
};



// Employee cancels their own pending leave request.
export const cancelLeaveRequest = async (id, employeeId) => {
  const leave = await LeaveRequest.findOne({
    _id: id,
    employee: employeeId,
  });

  if (!leave) {
    const error = new Error("Leave request not found.");
    error.statusCode = 404;
    throw error;
  }

  if (leave.status !== "Pending") {
    const error = new Error(
      "Only pending leave requests can be cancelled."
    );
    error.statusCode = 409;
    throw error;
  }

  leave.status = "Cancelled";

  await leave.save();

  return leave;
};
