
import mongoose from "mongoose";

import LeaveRequest from "../models/LeaveRequest.js";
import LeaveBalance from "../models/LeaveBalance.js";
import LeaveTransaction from "../models/LeaveTransaction.js";

import Holiday from "../../attendance/models/Holiday.js";
import Employee from "../../employees/models/Employee.js";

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

// Add one calendar day to a YYYY-MM-DD string.
const addCalendarDay = (dateString) => {
  const [year, month, day] = dateString.split("-").map(Number);

  const date = new Date(
    Date.UTC(year, month - 1, day + 1)
  );

  return [
    date.getUTCFullYear(),
    String(date.getUTCMonth() + 1).padStart(2, "0"),
    String(date.getUTCDate()).padStart(2, "0"),
  ].join("-");
};

// Calculate working leave days.
// Sunday and configured holidays are excluded.
// Saturday remains a working day.
export const calculateWorkingLeaveDays = async (
  startDate,
  endDate,
  dayType,
  session
) => {
  const startKey = getLocalDateKey(startDate);
  const endKey = getLocalDateKey(endDate);

  const holidays = await Holiday.find({
    isActive: true,
    date: {
      $gte: startKey,
      $lte: endKey,
    },
  })
    .select("date")
    .session(session || null)
    .lean();

  const holidayDates = new Set(
    holidays.map((holiday) => holiday.date)
  );

  if (dayType === "HalfDay") {
    if (startKey !== endKey) {
      throw new Error(
        "Half-day leave must have the same start and end date."
      );
    }

    const [year, month, day] = startKey.split("-").map(Number);

    const weekday = new Date(
      Date.UTC(year, month - 1, day)
    ).getUTCDay();

    if (weekday === 0 || holidayDates.has(startKey)) {
      return 0;
    }

    return 0.5;
  }

  let totalDays = 0;
  let currentDate = startKey;

  while (currentDate <= endKey) {
    const [year, month, day] = currentDate
      .split("-")
      .map(Number);

    const weekday = new Date(
      Date.UTC(year, month - 1, day)
    ).getUTCDay();

    const isSunday = weekday === 0;
    const isHoliday = holidayDates.has(currentDate);

    if (!isSunday && !isHoliday) {
      totalDays += 1;
    }

    currentDate = addCalendarDay(currentDate);
  }

  return totalDays;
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
    dayType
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
            session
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
                idempotencyKey: `leave:${leave._id}:paid`,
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
                idempotencyKey: `leave:${leave._id}:unpaid`,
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
        leave.allocationStatus = "Allocated";
        leave.allocatedAt = new Date();
        leave.allocatedBy = userId;
      }

      leave.status = status;
      leave.reviewedBy = userId;
      leave.reviewedAt = new Date();
      leave.reviewNote = reviewNote;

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
