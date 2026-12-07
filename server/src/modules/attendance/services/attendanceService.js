
import mongoose from "mongoose";

import Attendance from "../models/Attendance.js";
import Employee from "../../employees/models/Employee.js";
import LeaveRequest from "../../leave/models/LeaveRequest.js";
import Notification from "../../notifications/models/Notification.js";

import {
  todayStr,
  isValidDateStr,
} from "../../../shared/utils/time.js";
import { RULES, addDays, monthBounds } from "../../../shared/utils/rules.js";
import { loadEmployeeCalendar, loadEmployeeCalendars } from "./workCalendar.js";
import {
  OFF_DAY_LABELS,
  leaveDaysByDate,
  missingDayStatus,
  missingDays,
  offDayReason,
  withFlag,
} from "./attendanceDays.js";
import {
  DEFAULT_SHIFT,
  currentRecord,
  earlyDepartureMinutes,
  isLateCheckIn,
  loadShiftForEmployee,
  maxBreakOf,
  shiftDayOf,
  shiftSnapshot,
  statusForMinutes,
} from "./shiftRules.js";

// =====================================
// ATTENDANCE POLICY
// Lateness, break limit and day status come from the employee's shift
// (services/shiftRules.js; the built-in default equals RULES). The monthly
// late allowance is company-wide (shared/utils/rules.js).
// =====================================

const MONTHLY_LATE_ALLOWANCE = RULES.LATE_ALLOWANCE_PER_MONTH;
const INDIA_OFFSET_MINUTES = 330;

const ATTENDANCE_STATUSES = [
  "Present",
  "Absent",
  "Half Day",
  "Late",
  "Leave",
];

const isStr = (value) =>
  typeof value === "string";

const EMPLOYEE_POPULATE = {
  path: "employee",
  select:
    "employeeId department designation personal.firstName personal.middleName personal.lastName user",
  populate: {
    path: "user",
    select: "name email",
  },
};

// =====================================
// DATE HELPERS
// =====================================

// Convert YYYY-MM-DD into India timezone UTC boundaries.
const getIndiaDayRange = (date) => {
  const [year, month, day] = date.split("-").map(Number);

  const start = new Date(
    Date.UTC(year, month - 1, day) -
      INDIA_OFFSET_MINUTES * 60 * 1000
  );

  const nextDay = new Date(
    start.getTime() + 24 * 60 * 60 * 1000
  );

  const end = new Date(nextDay.getTime() - 1);

  return { start, end };
};

// Calculate whole minutes between two timestamps.
const getMinutesBetween = (start, end) => {
  if (!start || !end) return 0;

  return Math.max(
    Math.round(
      (new Date(end) - new Date(start)) / 60000
    ),
    0
  );
};

// Calculate actual working minutes, excluding lunch.
const getWorkingMinutes = (record, checkOutAt) => {
  const totalMinutes = getMinutesBetween(
    record.checkInAt,
    checkOutAt
  );

  const lunchMinutes = Number(
    record.lunchMinutes || 0
  );

  return Math.max(totalMinutes - lunchMinutes, 0);
};

// Rules a record was judged by: its shift snapshot, or the built-in
// default for records from before shifts existed.
const shiftOf = (record) => record?.shiftSnapshot || DEFAULT_SHIFT;

// The record check-out and lunch act on: today's, or last night's shift
// still running into this morning (shiftRules.currentRecord).
const findCurrentRecord = async (employeeId, now = new Date(), { lean = false } = {}) => {
  const today = todayStr(now);
  const query = Attendance.find({ employee: employeeId, date: { $in: [addDays(today, -1), today] } });
  return currentRecord(await (lean ? query.lean() : query), now);
};

const LEAVE_FIELDS = "employee leaveType startDate endDate dayType halfDaySession";

// Approved leaves of these employees overlapping [from, to] (IST dates).
const approvedLeaves = (employeeFilter, from, to) =>
  LeaveRequest.find({
    employee: employeeFilter,
    status: "Approved",
    startDate: { $lte: getIndiaDayRange(to).end },
    endDate: { $gte: getIndiaDayRange(from).start },
  })
    .select(LEAVE_FIELDS)
    .lean();

// The employee's approved leave on `date` ({ dayType, ... }), or null.
const approvedLeaveOn = async (employeeId, date) =>
  leaveDaysByDate(await approvedLeaves(employeeId, date, date), date, date).get(date) || null;

// =====================================
// MONTHLY LATE ARRIVAL HELPER
// =====================================

const getMonthlyLateCount = async (employeeId, date) => {
  const currentMonth = date.slice(0, 7);

  return Attendance.countDocuments({
    employee: employeeId,
    date: {
      $gte: `${currentMonth}-01`,
      $lte: `${currentMonth}-31`,
    },
    isLate: true,
  });
};

// =====================================
// EMPLOYEE NAME HELPER
// =====================================

const getEmployeeName = (employee) => {
  const personal = employee.personal || {};

  return (
    [
      personal.firstName,
      personal.middleName,
      personal.lastName,
    ]
      .filter(Boolean)
      .join(" ") ||
    employee.user?.name ||
    "Employee"
  );
};

// =====================================
// MANAGER HIERARCHY HELPER
// =====================================

// Get all direct and indirect reports of a manager.
const getSubordinateIds = async (managerId) => {
  const visited = new Set([String(managerId)]);
  const subordinateIds = [];

  let currentLevel = [managerId];

  while (currentLevel.length) {
    const children = await Employee.find({
      manager: { $in: currentLevel },
    }).select("_id");

    const nextLevel = [];

    for (const child of children) {
      const id = String(child._id);

      if (!visited.has(id)) {
        visited.add(id);
        subordinateIds.push(child._id);
        nextLevel.push(child._id);
      }
    }

    currentLevel = nextLevel;
  }

  return subordinateIds;
};


export const checkInService = async (employee) => {
  const now = new Date();
  const shift = await loadShiftForEmployee(employee);

  // The shift's date: yesterday for a night shift checked into after
  // midnight (shiftRules.shiftDayOf); `minutes` count from that date.
  const { date, minutes } = shiftDayOf(now, shift);

  const [calendar, leaveToday] = await Promise.all([
    loadEmployeeCalendar(employee, { from: date, to: date }),
    approvedLeaveOn(employee._id, date),
  ]);

  // Checking in on a weekly off, holiday or approved full-day leave is
  // allowed, and flagged for HR. Lateness doesn't apply on such a day.
  const offDay = offDayReason(calendar, date, leaveToday);

  // Late after the shift's start time plus grace (09:45 IST by default).
  const late = !offDay && isLateCheckIn(minutes, shift);

  try {
    // Create attendance first.
    const record = await Attendance.create({
      employee: employee._id,
      date,
      checkInAt: now,
      shift: shift._id || null,
      shiftSnapshot: shiftSnapshot(shift),
      status: "Present",
      isLate: late,
      flags: offDay ? ["worked_on_off_day"] : [],
      offDayReason: offDay,
      totalMinutes: 0,
      workingMinutes: 0,
      lunchMinutes: 0,
    });

    if (offDay) {
      return {
        statusCode: 201,
        data: {
          message: `Check-in successful. Today is ${OFF_DAY_LABELS[offDay]} for you, so HR will see this day flagged.`,
          record,
          lateInfo: null,
          offDayReason: offDay,
        },
      };
    }

    // On-time check-in.
    if (!late) {
      return {
        statusCode: 201,
        data: {
          message: "Check-in successful. You are on time.",
          record,
          lateInfo: null,
        },
      };
    }

    // Calculate monthly late count.
    const monthlyLateCount = await getMonthlyLateCount(
      employee._id,
      date
    );

    const exceededAllowance =
      monthlyLateCount > MONTHLY_LATE_ALLOWANCE;

    const remainingLates = Math.max(
      MONTHLY_LATE_ALLOWANCE - monthlyLateCount,
      0
    );

    // Employee details from authenticated employee profile.
    const employeeName = getEmployeeName(employee);
    const employeeCode = employee.employeeId || "";
    const department = employee.department || "";

    // Original warning messages.
    let warningText;

    if (exceededAllowance) {
      warningText =
        `You have checked in late ${monthlyLateCount} times this month. ` +
        `Your monthly allowance of ${MONTHLY_LATE_ALLOWANCE} late check-ins has been exceeded. ` +
        "This attendance has been flagged for HR review.";
    } else {
      const ordinal =
        monthlyLateCount === 1 ? "1st" : "2nd";

      warningText =
        `This is your ${ordinal} late check-in this month. ` +
        `${remainingLates} late allowance remaining this month.`;
    }

    // Create HR notification without affecting attendance.
    let notificationCreated = false;

    try {
      await Notification.findOneAndUpdate(
        {
          recipientRole: "hr",
          type: "LATE_ARRIVAL",
          attendance: record._id,
        },
        {
          $setOnInsert: {
            recipientRole: "hr",
            type: "LATE_ARRIVAL",

            title: exceededAllowance
              ? "Monthly Late Allowance Exceeded"
              : "Employee Late Arrival",

            message:
              `${employeeName} checked in late on ${date}. ` +
              `Monthly late count: ${monthlyLateCount}.`,

            employee: employee._id,
            attendance: record._id,

            data: {
              employeeName,
              employeeCode,
              department,
              attendanceDate: date,
              checkInAt: now,
              monthlyLateCount,
              allowedLates: MONTHLY_LATE_ALLOWANCE,
              exceededAllowance,
            },

            isRead: false,
          },
        },
        {
          upsert: true,
          returnDocument: "after",
          setDefaultsOnInsert: true,
        }
      );

      notificationCreated = true;
    } catch (notificationError) {
      console.error(
        "Late arrival notification creation failed:",
        notificationError
      );
    }

    return {
      statusCode: 201,
      data: {
        message: "Check-in successful. You are marked late.",
        record,
        lateInfo: {
          isLate: true,
          monthlyLateCount,
          allowedLates: MONTHLY_LATE_ALLOWANCE,
          remainingLates,
          exceededAllowance,
          warningText,
        },
        notificationCreated,
      },
    };
  } catch (error) {
    if (error.code === 11000) {
      const duplicateError = new Error(
        "Already checked in today."
      );

      duplicateError.statusCode = 409;
      throw duplicateError;
    }

    throw error;
  }
};


export const lunchOutService = async (employeeId) => {
  const record = await findCurrentRecord(employeeId);

  if (!record) {
    return {
      statusCode: 400,
      data: {
        message: "Please check in before starting lunch.",
      },
    };
  }

  if (record.checkOutAt) {
    return {
      statusCode: 400,
      data: {
        message: "You have already checked out today.",
      },
    };
  }

  if (record.lunchOutAt && !record.lunchInAt) {
    return {
      statusCode: 409,
      data: {
        message: "Your lunch break is already in progress.",
      },
    };
  }

  if (record.lunchInAt) {
    return {
      statusCode: 409,
      data: {
        message: "You have already completed your lunch break today.",
      },
    };
  }

  const now = new Date();

  if (now < record.checkInAt) {
    return {
      statusCode: 400,
      data: {
        message: "Invalid lunch start time.",
      },
    };
  }

  record.lunchOutAt = now;

  await record.save();

  return {
    statusCode: 200,
    data: {
      message: "Lunch break started successfully.",
      record,
    },
  };
};


export const lunchInService = async (employeeId) => {
  const record = await findCurrentRecord(employeeId);

  if (!record) {
    return {
      statusCode: 400,
      data: {
        message: "Attendance record not found.",
      },
    };
  }

  if (record.checkOutAt) {
    return {
      statusCode: 400,
      data: {
        message: "You have already checked out today.",
      },
    };
  }

  if (!record.lunchOutAt) {
    return {
      statusCode: 400,
      data: {
        message: "Please start your lunch break first.",
      },
    };
  }

  if (record.lunchInAt) {
    return {
      statusCode: 409,
      data: {
        message: "Lunch break has already been completed.",
      },
    };
  }

  const now = new Date();

  if (now < record.lunchOutAt) {
    return {
      statusCode: 400,
      data: {
        message: "Invalid lunch return time.",
      },
    };
  }

  const lunchMinutes = getMinutesBetween(
    record.lunchOutAt,
    now
  );

  record.lunchInAt = now;
  record.lunchMinutes = lunchMinutes;

  // Preserve actual duration.
  // Do not prevent the employee from returning after the shift's limit.
  const maxBreak = maxBreakOf(shiftOf(record));
  record.lunchOverLimit =
    lunchMinutes > maxBreak;

  await record.save();

  return {
    statusCode: 200,
    data: {
      message: record.lunchOverLimit
        ? `Lunch completed in ${lunchMinutes} minutes. The permitted lunch duration is ${maxBreak} minutes.`
        : "Lunch completed successfully.",
      record,
      lunchOverLimit: record.lunchOverLimit,
    },
  };
};


export const checkOutService = async (employeeId) => {
  const record = await findCurrentRecord(employeeId);

  if (!record) {
    return {
      statusCode: 400,
      data: {
        message: "Please check in first.",
      },
    };
  }

  if (record.checkOutAt) {
    return {
      statusCode: 409,
      data: {
        message: "Already checked out today.",
      },
    };
  }

  if (record.lunchOutAt && !record.lunchInAt) {
    return {
      statusCode: 400,
      data: {
        message: "Please complete your lunch break before checking out.",
      },
    };
  }

  const checkOutAt = new Date();

  if (checkOutAt < record.checkInAt) {
    return {
      statusCode: 400,
      data: {
        message: "Invalid check-out time.",
      },
    };
  }

  record.checkOutAt = checkOutAt;

  // Total elapsed duration, including lunch.
  record.totalMinutes = getMinutesBetween(
    record.checkInAt,
    checkOutAt
  );

  // Actual working duration, excluding lunch.
  record.workingMinutes = getWorkingMinutes(
    record,
    checkOutAt
  );

  // Determine attendance from actual working duration.
  record.status = statusForMinutes(
    record.workingMinutes,
    shiftOf(record)
  );

  // Early departure: before the shift's end, unless the day is off or
  // the afternoon is approved leave (shiftRules.earlyDepartureMinutes).
  const earlyMinutes = earlyDepartureMinutes({
    date: record.date,
    checkOutAt,
    shift: shiftOf(record),
    offDay: record.offDayReason || null,
    leave: await approvedLeaveOn(employeeId, record.date),
  });
  record.earlyDepartureMinutes = earlyMinutes;
  record.flags = withFlag(record.flags, "left_early", earlyMinutes > 0);

  await record.save();

  return {
    statusCode: 200,
    data: {
      message: earlyMinutes > 0
        ? `Check-out successful. You left ${earlyMinutes} minutes before your shift ends, so the day is marked as an early departure.`
        : "Check-out successful.",
      record,
      attendanceSummary: {
        totalMinutes: record.totalMinutes,
        lunchMinutes: record.lunchMinutes,
        workingMinutes: record.workingMinutes,
        isLate: record.isLate,
        earlyDepartureMinutes: earlyMinutes,
        status: record.status,
      },
    },
  };
};


// employee: the Employee document (needs _id, company, locationId,
// joiningDate). With a month, past working days without a record are
// added as synthetic Absent / Leave records (attendanceDays.missingDays).
export const myHistoryService = async (employee, month) => {
  const employeeId = employee._id;

  if (
    month !== undefined &&
    (
      typeof month !== "string" ||
      !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)
    )
  ) {
    return {
      statusCode: 400,
      data: {
        message: "Month must be in YYYY-MM format.",
      },
    };
  }

  const filter = {
    employee: employeeId,
  };

  if (month) {
    const [year, monthNumber] = month
      .split("-")
      .map(Number);

    const lastDay = new Date(
      Date.UTC(year, monthNumber, 0)
    ).getUTCDate();

    filter.date = {
      $gte: `${month}-01`,
      $lte: `${month}-${String(lastDay).padStart(2, "0")}`,
    };
  }

  const records = await Attendance.find(filter)
    .sort({ date: -1 })
    .lean();

  let items = records;

  const today = todayStr();

  if (month && `${month}-01` < today) {
    const { start: from, end: to } = monthBounds(month);
    const [calendar, leaves] = await Promise.all([
      loadEmployeeCalendar(employee, { from, to }),
      approvedLeaves(employeeId, from, to),
    ]);
    const leaveByDate = leaveDaysByDate(leaves, from, to);

    const missing = missingDays({
      month,
      today,
      joiningDate: employee.joiningDate ? todayStr(new Date(employee.joiningDate)) : null,
      recordedDates: new Set(records.map((record) => record.date)),
      calendar,
      leaveByDate,
    });

    // Leave on days with a record too (e.g. a half-day leave and half a
    // day worked).
    const withLeave = records.map((record) => ({ ...record, leave: leaveByDate.get(record.date) || null }));

    items = [...withLeave, ...missing].sort((a, b) => b.date.localeCompare(a.date));
  }

  const summary = {};

  for (const record of items) {
    summary[record.status] =
      (summary[record.status] || 0) + 1;

    if (record.isLate) {
      summary.LateArrival =
        (summary.LateArrival || 0) + 1;
    }

    if (record.flags?.includes("left_early")) {
      summary.EarlyDeparture =
        (summary.EarlyDeparture || 0) + 1;
    }
  }

  // The record check-out and lunch would act on now (today's, or a night
  // shift that started yesterday), whatever month is shown.
  const current = await findCurrentRecord(employeeId, new Date(), { lean: true });

  return {
    statusCode: 200,
    data: {
      items,
      summary,
      current,
    },
  };
};

export const listAllService = async (
  query,
  userRole,
  managerEmployeeId
) => {
  const {
    date,
    employee,
    status,
    department,
  } = query;

  // Validate filter types.
  if (
    [date, employee, status, department].some(
      (value) =>
        value !== undefined && !isStr(value)
    )
  ) {
    return {
      statusCode: 400,
      data: {
        message: "Invalid filter values.",
      },
    };
  }

  if (date && !isValidDateStr(date)) {
    return {
      statusCode: 400,
      data: {
        message: "Date must be in YYYY-MM-DD format.",
      },
    };
  }

  if (
    status &&
    !ATTENDANCE_STATUSES.includes(status)
  ) {
    return {
      statusCode: 400,
      data: {
        message: "Invalid attendance status.",
      },
    };
  }

  if (
    employee &&
    !mongoose.isValidObjectId(employee)
  ) {
    return {
      statusCode: 400,
      data: {
        message: "Invalid employee ID.",
      },
    };
  }

  const isAdmin = userRole === "hr";
  const isManager = userRole === "manager";

  if (!isAdmin && !isManager) {
    return {
      statusCode: 403,
      data: {
        message:
          "You are not allowed to view team attendance.",
      },
    };
  }

  // Build employee access scope.
  let allowedIds = null;

  if (isManager) {
    if (!managerEmployeeId) {
      return {
        statusCode: 403,
        data: {
          message: "Manager employee profile not found.",
        },
      };
    }

    allowedIds = await getSubordinateIds(
      managerEmployeeId
    );
  }

  // Apply department restriction.
  if (department) {
    const departmentIds = await Employee.find({
      department,
    }).distinct("_id");

    if (allowedIds !== null) {
      const allowedSet = new Set(
        allowedIds.map(String)
      );

      allowedIds = departmentIds.filter((id) =>
        allowedSet.has(String(id))
      );
    } else {
      allowedIds = departmentIds;
    }
  }

  // Verify requested employee belongs to final access scope.
  if (
    employee &&
    allowedIds !== null &&
    !allowedIds.some(
      (id) => String(id) === employee
    )
  ) {
    return {
      statusCode: 403,
      data: {
        message:
          "You cannot access this employee's attendance.",
      },
    };
  }

  if (
    allowedIds !== null &&
    allowedIds.length === 0
  ) {
    return {
      statusCode: 200,
      data: [],
    };
  }

  // Build attendance query.
  const filter = {};

  if (date) {
    filter.date = date;
  }

  if (status) {
    filter.status = status;
  }

  if (employee) {
    filter.employee = employee;
  } else if (allowedIds !== null) {
    filter.employee = {
      $in: allowedIds,
    };
  }

  const items = await Attendance.find(filter)
    .populate(EMPLOYEE_POPULATE)
    .sort({ date: -1, checkInAt: -1 })
    .limit(200);

  // Calculate synthetic Absent / Leave records
  // for past or current working days.
  // Weekly offs and holidays are checked per employee below (each
  // company has its own working days).
  const wantsSynthetic =
    Boolean(date) &&
    !employee &&
    date <= todayStr() &&
    (!status || ["Absent", "Leave"].includes(status));

  let extra = [];

  // Approved leave per employee on `date` (single-date views only), shown
  // on real and synthetic rows alike.
  const leaveByEmployee = new Map();

  if (date) {
    const leaveScope = employee ? employee : allowedIds !== null ? { $in: allowedIds } : { $exists: true };
    const leaves = await approvedLeaves(leaveScope, date, date);
    const byEmployee = new Map();
    for (const leave of leaves) {
      const key = String(leave.employee);
      byEmployee.set(key, [...(byEmployee.get(key) || []), leave]);
    }
    for (const [key, list] of byEmployee) {
      const day = leaveDaysByDate(list, date, date).get(date);
      if (day) leaveByEmployee.set(key, day);
    }
  }

  const leaveOn = (employeeId) => leaveByEmployee.get(String(employeeId)) || null;

  if (wantsSynthetic) {
    const { end } = getIndiaDayRange(date);

    const empFilter = {
      employmentStatus: {
        $in: ["active", "probation"],
      },
      joiningDate: {
        $lte: end,
      },
    };

    if (department) {
      empFilter.department = department;
    }

    if (allowedIds !== null) {
      empFilter._id = {
        $in: allowedIds,
      };
    }

    const [
      employees,
      marked,
    ] = await Promise.all([
      Employee.find(empFilter)
        .select(
          "employeeId department designation personal.firstName personal.middleName personal.lastName user company locationId"
        )
        .populate("user", "name email"),

      Attendance.find({
        date,
      }).distinct("employee"),
    ]);

    const markedSet = new Set(
      marked.map(String)
    );

    const calendars = await loadEmployeeCalendars(employees, {
      from: date,
      to: date,
    });

    extra = employees
      .filter(
        (employeeRecord) =>
          !markedSet.has(String(employeeRecord._id)) &&
          calendars.get(String(employeeRecord._id)).isWorkingDay(date)
      )
      .map((employeeRecord) => {
        // Full-day leave: Leave. Half-day leave: Absent for the half
        // not covered, with the leave attached.
        const leave = leaveOn(employeeRecord._id);

        return {
          _id: `synthetic-${employeeRecord._id}`,
          synthetic: true,
          leave,
          flags: [],

          employee: {
            _id: employeeRecord._id,
            employeeId: employeeRecord.employeeId,
            department: employeeRecord.department,
            designation: employeeRecord.designation,
            personal: employeeRecord.personal,

            user: {
              name: employeeRecord.user?.name || "-",
              email: employeeRecord.user?.email || "",
            },
          },

          date,
          checkInAt: null,
          checkOutAt: null,
          totalMinutes: 0,
          workingMinutes: 0,
          lunchMinutes: 0,
          isLate: false,
          status: missingDayStatus(leave),
        };
      })
      .filter(
        (record) =>
          !status || record.status === status
      );
  }

  const records = date
    ? items.map((record) => ({ ...record.toObject(), leave: leaveOn(record.employee?._id) }))
    : items;

  return {
    statusCode: 200,
    data: [
      ...records,
      ...extra,
    ],
  };
};