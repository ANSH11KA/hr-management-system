// Attendance regularisation rules. Pure: no database access.
//
// An employee asks to correct a past day (forgot to check out, forgot to
// check in, wrong times) by giving the check-in and check-out times and a
// reason. Their manager (direct or indirect) or HR approves it, which
// writes the times to the day's attendance record and recomputes it by
// the record's shift.

import { addDays } from "../../../shared/utils/rules.js";
import { isValidDateStr, todayStr } from "../../../shared/utils/time.js";
import { withFlag } from "./attendanceDays.js";
import { earlyDepartureMinutes, isLateCheckIn, statusForMinutes, toMinutes } from "./shiftRules.js";

// How far back a day can be regularised, in days before today.
export const REGULARISATION_WINDOW_DAYS = 30;

export const REGULARISATION_STATUSES = Object.freeze(["Pending", "Approved", "Rejected", "Cancelled"]);

// times     correct the check-in / check-out times (manager or HR approves)
// full_day  raise a Half day to Full day, with a reason (only HR approves;
//           docs/LEAVE_POLICY.md "Full-day approval")
export const REGULARISATION_TYPES = Object.freeze(["times", "full_day"]);

const httpError = (statusCode, message, fields) =>
  Object.assign(new Error(message), { statusCode, ...(fields ? { fields } : {}) });

// "YYYY-MM-DD" + "HH:MM" in IST -> Date.
export const istInstant = (date, time) => new Date(`${date}T${time}:00+05:30`);

// IST "HH:MM" of a Date, for pre-filling forms.
export const istTime = (value) => {
  if (!value) return "";
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(value));
  const part = (type) => parts.find((item) => item.type === type)?.value;
  return `${part("hour")}:${part("minute")}`;
};

// How far back HR can enter attendance for an employee (manual entry).
export const MANUAL_ENTRY_WINDOW_DAYS = 90;

// Validate a request body. Throws 400 with per-field messages.
//   today: "YYYY-MM-DD" (IST); joiningDate: "YYYY-MM-DD" or null
//   isNightShift: the day's shift ends the next day, so a check-out
//   earlier than the check-in means the next morning
//   byHr: HR's manual entry: today is allowed too, once the check-out
//   time has passed (`now`)
export const validateRegularisationInput = (
  body = {},
  { today, joiningDate = null, isNightShift = false, windowDays = REGULARISATION_WINDOW_DAYS, byHr = false, now = new Date() }
) => {
  const errors = {};
  const text = (value) => (typeof value === "string" ? value.trim() : "");

  const date = text(body.date);
  const earliest = addDays(today, -windowDays);
  if (!isValidDateStr(date)) errors.date = byHr ? "Select the date." : "Select the date to correct.";
  else if (byHr ? date > today : date >= today) {
    errors.date = byHr ? "The date can't be in the future." : "Only past days can be regularised. Use check-in and check-out for today.";
  } else if (date < earliest) {
    errors.date = `Days more than ${windowDays} days ago can't be ${byHr ? "entered" : "regularised"}.`;
  } else if (joiningDate && date < joiningDate) {
    errors.date = byHr ? "This day is before the employee's joining date." : "This day is before your joining date.";
  }

  const checkIn = text(body.checkIn);
  const checkOut = text(body.checkOut);
  const inMinutes = toMinutes(checkIn);
  const outMinutes = toMinutes(checkOut);
  if (inMinutes === null) errors.checkIn = "Enter the check-in time as HH:MM.";
  if (outMinutes === null) errors.checkOut = "Enter the check-out time as HH:MM.";
  if (inMinutes !== null && outMinutes !== null) {
    if (outMinutes === inMinutes) errors.checkOut = "Check-out must be after check-in.";
    else if (outMinutes < inMinutes && !isNightShift) {
      errors.checkOut = "Check-out must be after check-in on the same day.";
    }
  }

  const reason = text(body.reason);
  if (reason.length < 5) errors.reason = "Explain what needs correcting (at least 5 characters).";
  else if (reason.length > 500) errors.reason = "Reason must not exceed 500 characters.";

  if (Object.keys(errors).length) {
    const messages = Object.values(errors);
    throw httpError(400, messages.length === 1 ? messages[0] : `Please fix ${messages.length} fields.`, errors);
  }

  const checkInAt = istInstant(date, checkIn);
  const checkOutAt = istInstant(outMinutes < inMinutes ? addDays(date, 1) : date, checkOut);
  if (byHr && checkOutAt > now) {
    throw httpError(400, "The check-out time hasn't come yet.", { checkOut: "The check-out time hasn't come yet." });
  }
  return { date, checkInAt, checkOutAt, reason };
};

const minutesBetween = (start, end) => Math.max(Math.round((new Date(end) - new Date(start)) / 60000), 0);

// IST minutes after midnight of a Date.
const istMinutesOfDay = (value) => toMinutes(istTime(value));

// The attendance fields an approved request sets. Pure.
//   record: the day's attendance (or null when there was none)
//   shift: the rules to judge by (the record's snapshot, else the shift
//          that applies now)
//   offDay: offDayReason for the date (no lateness on an off day)
//   date: the business date (default: the check-in's IST date)
//   leave: the day's approved leave, for early departure
// A lunch break is kept only if it lies inside the corrected times.
export const regularisedFields = ({
  record = null,
  checkInAt,
  checkOutAt,
  shift,
  offDay = null,
  date = todayStr(new Date(checkInAt)),
  leave = null,
}) => {
  const totalMinutes = minutesBetween(checkInAt, checkOutAt);

  const lunchInside =
    record?.lunchOutAt &&
    record?.lunchInAt &&
    new Date(record.lunchOutAt) >= new Date(checkInAt) &&
    new Date(record.lunchInAt) <= new Date(checkOutAt);
  const lunchMinutes = lunchInside ? Number(record.lunchMinutes || 0) : 0;

  const workingMinutes = Math.max(totalMinutes - lunchMinutes, 0);

  // New times are judged afresh, so an earlier Full-day approval no longer applies.
  const flags = new Set((record?.flags || []).filter((flag) => flag !== "missed_punch" && flag !== "full_day_approved"));
  if (offDay) flags.add("worked_on_off_day");
  else flags.delete("worked_on_off_day");
  const earlyMinutes = earlyDepartureMinutes({ date, checkOutAt, shift, offDay, leave });

  return {
    checkInAt,
    checkOutAt,
    lunchOutAt: lunchInside ? record.lunchOutAt : null,
    lunchInAt: lunchInside ? record.lunchInAt : null,
    lunchMinutes,
    totalMinutes,
    workingMinutes,
    isLate: !offDay && isLateCheckIn(istMinutesOfDay(checkInAt), shift),
    earlyDepartureMinutes: earlyMinutes,
    status: statusForMinutes(workingMinutes, shift),
    flags: withFlag([...flags], "left_early", earlyMinutes > 0),
    offDayReason: offDay,
  };
};

// An HR user's own request (requesterIsHr: organisation-wide attendance)
// goes to their manager, directly or further up; only when nobody in their
// chain can review (requesterHasManager false: no active manager, or only
// ones without the review permission) does another HR user review it. Same rule as leave
// (leaveService.assertCanReviewLeave). Throws 403 when the reviewer isn't
// in the requester's chain. Returns true when the rule applied.
const hrRequesterRule = ({ requestEmployeeId, subordinateIds, requesterIsHr, requesterHasManager }) => {
  if (!(requesterIsHr && requesterHasManager)) return false;
  if (subordinateIds.some((id) => String(id) === String(requestEmployeeId))) return true;
  throw httpError(403, "An HR user's request is approved by their manager.");
};

// Who may approve or reject. Same rules as leave: nobody reviews their
// own request; an HR user's request goes to their manager (another HR user
// if they have none); reviewers with organisation-wide attendance see
// anyone else's; others only their direct and indirect reports.
//   subordinateIds: the reviewer's direct and indirect reports (also for
//   org-wide reviewers, for the HR requester rule)
export const assertCanReviewRegularisation = ({
  requestEmployeeId,
  reviewerEmployeeId = null,
  orgWide = false,
  subordinateIds = [],
  requesterIsHr = false,
  requesterHasManager = false,
}) => {
  if (reviewerEmployeeId && String(reviewerEmployeeId) === String(requestEmployeeId)) {
    throw httpError(403, "You can't review your own regularisation request.");
  }
  if (hrRequesterRule({ requestEmployeeId, subordinateIds, requesterIsHr, requesterHasManager })) return;
  if (orgWide) return;
  if (subordinateIds.some((id) => String(id) === String(requestEmployeeId))) return;
  throw httpError(403, "You can only review requests from your reporting employees.");
};

// --------------------------------------------------
// Full-day approval
// --------------------------------------------------

// Validate a "full_day" request. Pure. Throws 400 with per-field messages.
//   record: the day's attendance (null when there is none)
export const validateFullDayRequest = (
  body = {},
  { today, joiningDate = null, record = null, windowDays = REGULARISATION_WINDOW_DAYS }
) => {
  const errors = {};
  const text = (value) => (typeof value === "string" ? value.trim() : "");

  const date = text(body.date);
  const earliest = addDays(today, -windowDays);
  if (!isValidDateStr(date)) errors.date = "Select the day.";
  else if (date >= today) errors.date = "Only past days can be raised to Full day.";
  else if (date < earliest) errors.date = `Days more than ${windowDays} days ago can't be changed.`;
  else if (joiningDate && date < joiningDate) errors.date = "This day is before your joining date.";
  else if (record?.status !== "Half Day") errors.date = "Only a Half day can be raised to Full day.";

  const reason = text(body.reason);
  if (reason.length < 5) errors.reason = "Explain why this day should count as a full day (at least 5 characters).";
  else if (reason.length > 500) errors.reason = "Reason must not exceed 500 characters.";

  if (Object.keys(errors).length) {
    const messages = Object.values(errors);
    throw httpError(400, messages.length === 1 ? messages[0] : `Please fix ${messages.length} fields.`, errors);
  }
  return { type: "full_day", date, reason };
};

// Only HR approves a Full-day request, and never their own. An HR user's
// own Full-day request follows the HR requester rule above: their manager
// approves it, or another HR user when they have no active manager.
export const assertCanReviewFullDay = ({
  isHr,
  requestEmployeeId,
  reviewerEmployeeId = null,
  subordinateIds = [],
  requesterIsHr = false,
  requesterHasManager = false,
}) => {
  if (reviewerEmployeeId && String(reviewerEmployeeId) === String(requestEmployeeId)) {
    throw httpError(403, "You can't review your own request.");
  }
  if (hrRequesterRule({ requestEmployeeId, subordinateIds, requesterIsHr, requesterHasManager })) return;
  if (!isHr) throw httpError(403, "Only HR can approve a Full-day request.");
};

// Whether a reviewer may act on a request (either type). Never throws.
export const canReviewRequest = (request, { isHr, reviewerEmployeeId = null, orgWide = false, subordinateIds = [], requesterIsHr = false, requesterHasManager = false }) => {
  try {
    const common = { requestEmployeeId: request.employee?._id ?? request.employee, reviewerEmployeeId, subordinateIds, requesterIsHr, requesterHasManager };
    if (request.type === "full_day") assertCanReviewFullDay({ ...common, isHr });
    else assertCanReviewRegularisation({ ...common, orgWide });
    return true;
  } catch (error) {
    if (error.statusCode === 403) return false;
    throw error;
  }
};

// The attendance fields an approved Full-day request sets. Pure. The day
// must still be a Half day (it may have been corrected since).
export const fullDayFields = (record) => {
  if (record?.status !== "Half Day") {
    throw httpError(409, "This day is no longer a Half day, so it can't be raised to Full day.");
  }
  return { status: "Present", flags: [...new Set([...(record.flags || []), "full_day_approved"])] };
};
