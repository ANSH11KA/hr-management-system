// Attendance day rules that need no database: approved leave per date,
// what a working day without a record counts as, off-day check-ins and
// the missed-punch filter. attendanceService and the missed-punch job use
// these; test/attendanceDays.test.js covers them.

import { addDays, computeMissedDays } from "../../../shared/utils/rules.js";
import { todayStr } from "../../../shared/utils/time.js";

// Attendance.flags values.
//   missed_punch       checked in, never checked out (set by the
//                      missed-punch job once the day is over)
//   worked_on_off_day  checked in on a weekly off, a holiday or a day of
//                      approved full-day leave (Attendance.offDayReason
//                      says which)
//   full_day_approved  a Half day raised to Full day by HR (a "full_day"
//                      regularisation; Attendance.regularisation links it)
//   left_early         checked out before the shift's end time
//                      (Attendance.earlyDepartureMinutes says by how much;
//                      shiftRules.earlyDepartureMinutes)
export const ATTENDANCE_FLAGS = Object.freeze(["missed_punch", "worked_on_off_day", "full_day_approved", "left_early"]);

// `flags` with `flag` added (on) or removed (off), each flag once.
export const withFlag = (flags, flag, on) => {
  const set = new Set(flags || []);
  if (on) set.add(flag);
  else set.delete(flag);
  return [...set];
};
export const OFF_DAY_REASONS = Object.freeze(["weekly_off", "holiday", "leave"]);

// Business date (IST) of a leave boundary stored as a Date.
const dateKey = (value) => (typeof value === "string" ? value.slice(0, 10) : todayStr(new Date(value)));

// Approved leave per date in [from, to]: Map(date -> { leaveId, leaveType,
// dayType, halfDaySession }). Two half days on the same date that cover
// both halves count as a full day; a full day wins over a half day.
export const leaveDaysByDate = (leaves, from, to) => {
  const byDate = new Map();
  for (const leave of leaves || []) {
    let date = dateKey(leave.startDate);
    const end = dateKey(leave.endDate);
    if (date < from) date = from;
    const stop = end < to ? end : to;
    const isHalf = leave.dayType === "HalfDay";
    for (; date <= stop; date = addDays(date, 1)) {
      const entry = {
        leaveId: leave._id || null,
        leaveType: leave.leaveType,
        dayType: isHalf ? "HalfDay" : "FullDay",
        halfDaySession: isHalf ? leave.halfDaySession || null : null,
      };
      const existing = byDate.get(date);
      if (!existing) {
        byDate.set(date, entry);
      } else if (existing.dayType === "HalfDay") {
        const otherHalf = isHalf && existing.halfDaySession && entry.halfDaySession && existing.halfDaySession !== entry.halfDaySession;
        if (!isHalf || otherHalf) byDate.set(date, { ...entry, dayType: "FullDay", halfDaySession: null });
      }
    }
  }
  return byDate;
};

// What a working day with no attendance record counts as: Leave when
// approved full-day leave covers it, otherwise Absent. A half-day leave
// covers only half, and nobody worked the other half, so the day is
// Absent with the leave attached for display.
export const missingDayStatus = (leave) => (leave?.dayType === "FullDay" ? "Leave" : "Absent");

// A synthetic record for a working day without attendance.
export const syntheticDay = (date, leave = null) => ({
  _id: `synthetic-${date}`,
  synthetic: true,
  date,
  checkInAt: null,
  checkOutAt: null,
  totalMinutes: 0,
  workingMinutes: 0,
  lunchMinutes: 0,
  isLate: false,
  flags: [],
  status: missingDayStatus(leave),
  leave: leave || null,
});

// Past working days of `month` with no record, as synthetic records (most
// recent first). Today never counts: the day isn't over.
//   calendar: the employee's work calendar (workCalendar.makeCalendar)
//   leaveByDate: from leaveDaysByDate
export const missingDays = ({ month, today, joiningDate, recordedDates, calendar, leaveByDate }) => {
  const fullDayLeave = new Set(
    [...leaveByDate].filter(([, leave]) => leave.dayType === "FullDay").map(([date]) => date)
  );
  const { missed } = computeMissedDays({
    month,
    today,
    joiningDate: joiningDate || "0000-00-00",
    recordedDates,
    leaveDates: fullDayLeave,
    isWorkingDay: calendar.isWorkingDay,
  });
  return missed.map(({ date }) => syntheticDay(date, leaveByDate.get(date) || null));
};

// Why a check-in on `date` is on an off day, or null for a normal working
// day: "weekly_off" | "holiday" | "leave" (approved full-day leave).
// Half-day leave is a normal working day for the other half.
export const offDayReason = (calendar, date, leave = null) => {
  const kind = calendar.dayKind(date);
  if (kind !== "working") return kind;
  if (leave?.dayType === "FullDay") return "leave";
  return null;
};

export const OFF_DAY_LABELS = Object.freeze({
  weekly_off: "a weekly off",
  holiday: "a holiday",
  leave: "a day of approved leave",
});

// Records that checked in and never checked out, once their day is over.
// A night shift may still be running into the next morning, so it gets
// one extra day.
export const missedPunchFilter = (today, { since = null } = {}) => {
  const yesterday = addDays(today, -1);
  const filter = {
    checkInAt: { $ne: null },
    checkOutAt: null,
    flags: { $ne: "missed_punch" },
    $or: [
      { date: { $lt: yesterday } },
      { date: yesterday, "shiftSnapshot.isNightShift": { $ne: true } },
    ],
  };
  if (since) filter.$and = [{ date: { $gte: since } }];
  return filter;
};
