// Shift rules: which shift applies, and what a shift means for lateness
// and day status. Pure except loadShiftForEmployee.

import mongoose from "mongoose";

import Shift from "../models/Shift.js";
import Location from "../../organization/models/Location.js";
import { RULES, addDays } from "../../../shared/utils/rules.js";
import { minutesOfDay, todayStr } from "../../../shared/utils/time.js";

const hhmm = (minutes) =>
  `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

// The built-in shift: exactly today's RULES, so nothing changes until HR
// edits a shift.
export const DEFAULT_SHIFT = Object.freeze({
  _id: null,
  name: "General shift",
  code: "GEN",
  startTime: hhmm(RULES.OFFICE_START_MINUTES),
  endTime: hhmm(RULES.OFFICE_END_MINUTES),
  graceMinutes: RULES.LATE_AFTER_MINUTES - RULES.OFFICE_START_MINUTES,
  halfDayMinutes: RULES.HALF_DAY_MINUTES,
  fullDayMinutes: RULES.FULL_DAY_MINUTES,
  maxBreakMinutes: RULES.MAX_LUNCH_MINUTES,
  isNightShift: false,
  isDefault: true,
  isActive: true,
});

export const toMinutes = (time) => {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(time || ""));
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
};

// Minutes after midnight after which a check-in is late.
export const lateAfterMinutes = (shift = DEFAULT_SHIFT) =>
  toMinutes(shift.startTime) + Number(shift.graceMinutes ?? DEFAULT_SHIFT.graceMinutes);

export const isLateCheckIn = (minutesOfDay, shift = DEFAULT_SHIFT) => minutesOfDay > lateAfterMinutes(shift);

// Day status from working minutes (breaks excluded).
export const statusForMinutes = (workingMinutes, shift = DEFAULT_SHIFT) => {
  if (workingMinutes >= Number(shift.fullDayMinutes ?? DEFAULT_SHIFT.fullDayMinutes)) return "Present";
  if (workingMinutes >= Number(shift.halfDayMinutes ?? DEFAULT_SHIFT.halfDayMinutes)) return "Half Day";
  return "Absent";
};

export const maxBreakOf = (shift = DEFAULT_SHIFT) => Number(shift.maxBreakMinutes ?? DEFAULT_SHIFT.maxBreakMinutes);

// When the shift worked on business date `date` ends (a night shift: the
// next morning).
export const shiftEndAt = (date, shift = DEFAULT_SHIFT) => {
  const endTime = toMinutes(shift?.endTime) === null ? DEFAULT_SHIFT.endTime : shift.endTime;
  const endDate = shift?.isNightShift ? addDays(date, 1) : date;
  return new Date(`${endDate}T${endTime}:00+05:30`);
};

// Early departure (Attendance.flags "left_early"): how many minutes
// before the end of the shift of `date` the check-out was; 0 when not
// early. Like lateness it doesn't apply on an off day (weekly off,
// holiday, full-day leave), nor with approved second-half leave, when the
// afternoon is leave.
//   leave: the day's approved leave (attendanceDays.leaveDaysByDate entry)
export const earlyDepartureMinutes = ({ date, checkOutAt, shift = DEFAULT_SHIFT, offDay = null, leave = null }) => {
  if (!checkOutAt || offDay) return 0;
  if (leave?.dayType === "FullDay") return 0;
  if (leave?.dayType === "HalfDay" && leave.halfDaySession === "SecondHalf") return 0;
  return Math.max(Math.floor((shiftEndAt(date, shift) - new Date(checkOutAt)) / 60000), 0);
};

// Night shifts (isNightShift: the shift ends the next day). An attendance
// record is dated by the day its shift started, so a night shift's
// check-out, and a check-in after midnight, fall on the next calendar day.

// How long after a night shift's end time its check-out is still taken.
// Later than that, the day is left open (the missed-punch job flags it)
// and the employee regularises it.
export const NIGHT_CHECKOUT_WINDOW_MINUTES = 360;

// The business date a check-in at `now` belongs to, and the minutes from
// that date's midnight (above 1440 after midnight), for lateness. Night
// shift: a check-in after midnight but before the shift's end time belongs
// to the shift that started the evening before.
export const shiftDayOf = (now, shift = DEFAULT_SHIFT) => {
  const date = todayStr(now);
  const minutes = minutesOfDay(now);
  const end = toMinutes(shift?.endTime);
  if (shift?.isNightShift && end !== null && minutes < end) {
    return { date: addDays(date, -1), minutes: minutes + 1440 };
  }
  return { date, minutes };
};

// The record check-out and lunch act on at `now`, from the employee's
// records of yesterday and today: today's record, else yesterday's night
// shift until its check-out window has passed (also once checked out, so
// the page shows the finished shift rather than offering a new check-in).
// Null when there is none.
export const currentRecord = (records, now) => {
  const today = todayStr(now);
  const todays = (records || []).find((record) => record.date === today);
  if (todays) return todays;

  const yesterday = addDays(today, -1);
  const night = (records || []).find(
    (record) => record.date === yesterday && record.shiftSnapshot?.isNightShift && record.checkInAt
  );
  const end = toMinutes(night?.shiftSnapshot?.endTime);
  if (night && end !== null && minutesOfDay(now) <= end + NIGHT_CHECKOUT_WINDOW_MINUTES) return night;
  return null;
};

// What an attendance record keeps, so later edits to the shift don't
// change how a past day was judged.
export const shiftSnapshot = (shift = DEFAULT_SHIFT) => ({
  name: shift.name,
  startTime: shift.startTime,
  endTime: shift.endTime,
  graceMinutes: Number(shift.graceMinutes),
  halfDayMinutes: Number(shift.halfDayMinutes),
  fullDayMinutes: Number(shift.fullDayMinutes),
  maxBreakMinutes: Number(shift.maxBreakMinutes),
  isNightShift: Boolean(shift.isNightShift),
});

// Shift as shown to the employee.
export const publicShift = (shift = DEFAULT_SHIFT) => ({
  ...shiftSnapshot(shift),
  _id: shift._id || null,
  lateAfter: hhmm(lateAfterMinutes(shift)),
});

const idOf = (value) => String(value?._id || value || "");

// Pick the shift that applies. Pure.
// Candidates must be active and belong to the employee's company; the
// first usable of employee, location, company default wins, else
// DEFAULT_SHIFT.
export const pickShift = ({ companyId, employeeShift, locationShift, companyDefault }) => {
  for (const shift of [employeeShift, locationShift, companyDefault]) {
    if (!shift || shift.isActive === false) continue;
    if (companyId && shift.company && idOf(shift.company) !== idOf(companyId)) continue;
    return shift;
  }
  return DEFAULT_SHIFT;
};

// Validate a create/update body. Pure. Throws 400 with per-field messages.
export const validateShiftInput = (body = {}) => {
  const errors = {};
  const text = (value) => (typeof value === "string" ? value.trim() : "");
  const int = (name, label, { min, max, fallback }) => {
    const raw = body[name];
    if (raw === undefined || raw === null || raw === "") return fallback;
    const value = Number(raw);
    if (!Number.isInteger(value) || value < min || value > max) {
      errors[name] = `${label} must be a whole number from ${min} to ${max}.`;
    }
    return value;
  };

  const name = text(body.name);
  if (!name) errors.name = "Enter the shift name.";
  else if (name.length > 80) errors.name = "Name must not exceed 80 characters.";

  const code = text(body.code).toUpperCase();
  if (code.length > 20) errors.code = "Code must not exceed 20 characters.";

  if (!mongoose.isValidObjectId(body.company)) errors.company = "Select the company.";

  const startTime = text(body.startTime);
  const endTime = text(body.endTime);
  const start = toMinutes(startTime);
  const end = toMinutes(endTime);
  if (start === null) errors.startTime = "Enter the start time as HH:MM.";
  if (end === null) errors.endTime = "Enter the end time as HH:MM.";

  const isNightShift = body.isNightShift === undefined ? false : body.isNightShift;
  if (typeof isNightShift !== "boolean") errors.isNightShift = "Night shift must be true or false.";
  else if (start !== null && end !== null && !isNightShift && end <= start) {
    errors.endTime = "End time must be after the start time. Mark it as a night shift if it ends the next day.";
  }

  const graceMinutes = int("graceMinutes", "Grace period", { min: 0, max: 240, fallback: DEFAULT_SHIFT.graceMinutes });
  const halfDayMinutes = int("halfDayMinutes", "Half-day minutes", { min: 0, max: 1440, fallback: DEFAULT_SHIFT.halfDayMinutes });
  const fullDayMinutes = int("fullDayMinutes", "Full-day minutes", { min: 1, max: 1440, fallback: DEFAULT_SHIFT.fullDayMinutes });
  const maxBreakMinutes = int("maxBreakMinutes", "Break limit", { min: 0, max: 480, fallback: DEFAULT_SHIFT.maxBreakMinutes });
  if (!errors.halfDayMinutes && !errors.fullDayMinutes && halfDayMinutes > fullDayMinutes) {
    errors.halfDayMinutes = "Half-day minutes can't be more than full-day minutes.";
  }

  const flag = (key, fallback) => {
    const value = body[key] === undefined ? fallback : body[key];
    if (typeof value !== "boolean") errors[key] = "Must be true or false.";
    return value;
  };
  const isDefault = flag("isDefault", false);
  const isActive = flag("isActive", true);
  if (isDefault === true && isActive === false) errors.isActive = "The default shift must be active.";

  if (Object.keys(errors).length) {
    const messages = Object.values(errors);
    throw Object.assign(new Error(messages.length === 1 ? messages[0] : `Please fix ${messages.length} fields.`), {
      statusCode: 400,
      fields: errors,
    });
  }

  return {
    name,
    code,
    company: body.company,
    startTime,
    endTime,
    graceMinutes,
    halfDayMinutes,
    fullDayMinutes,
    maxBreakMinutes,
    isNightShift,
    isDefault,
    isActive,
  };
};

// The shift that applies to an Employee document today.
export const loadShiftForEmployee = async (employee, session = null) => {
  if (!employee) return DEFAULT_SHIFT;
  const companyId = idOf(employee.company) || null;

  // One at a time when in a transaction (its operations can't run in
  // parallel); otherwise two parallel rounds.
  const run = async (loaders) => {
    if (!session) return Promise.all(loaders.map((load) => load()));
    const results = [];
    for (const load of loaders) results.push(await load());
    return results;
  };
  const [employeeShift, location] = await run([
    () => (employee.shift ? Shift.findById(idOf(employee.shift)).session(session).lean() : null),
    () => (employee.locationId ? Location.findById(idOf(employee.locationId)).select("shift").session(session).lean() : null),
  ]);
  const [locationShift, companyDefault] = await run([
    () => (location?.shift ? Shift.findById(idOf(location.shift)).session(session).lean() : null),
    () => (companyId ? Shift.findOne({ company: companyId, isDefault: true, isActive: true }).session(session).lean() : null),
  ]);

  return pickShift({ companyId, employeeShift, locationShift, companyDefault });
};
