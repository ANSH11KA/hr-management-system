// Daily Activity Report rules. Pure: no database.
//
// Statuses: Draft -> Submitted -> (reviewer) Approved, Rejected or
// Revision Required -> (employee resubmits) Submitted ... Older reports
// may also be "Under Review" (some lines reviewed, per-line reviews).
//
// Deadline: a DAR for date D is due by the company's darDeadlineTime
// (default 11:00 IST) on D + 1. Submitting later marks it late; the first
// submission decides (resubmitting after a revision doesn't).
//
// Expected: a DAR is expected on the employee's working days (work
// calendar: no weekly off, no holiday) that aren't covered by full-day
// approved leave; half-day leave still expects one.

import { addDays } from "../../../shared/utils/rules.js";

export const DAR_STATUSES = Object.freeze(["Draft", "Submitted", "Under Review", "Approved", "Rejected", "Revision Required"]);
export const EDITABLE_STATUSES = Object.freeze(["Draft", "Revision Required"]);
export const DEFAULT_DEADLINE_TIME = "11:00";
export const MAX_DAY_HOURS = 24;
export const DAR_TEXT_FIELDS = Object.freeze({
  // request field -> stored field (the stored names predate the plan)
  workDescription: "workDescription",
  completedWork: "workCompleted",
  pendingWork: "inProgress",
  challenges: "blockers",
  nextDayPlan: "nextDayPlan",
});
export const DAR_TEXT_MAX = 3000;

const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });

export const isDeadlineTime = (value) => typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);

// The Date by which a DAR for reportDate is due.
export const darDeadline = (reportDate, time = DEFAULT_DEADLINE_TIME) => {
  const hhmm = isDeadlineTime(time) ? time : DEFAULT_DEADLINE_TIME;
  return new Date(`${addDays(reportDate, 1)}T${hhmm}:00+05:30`);
};

// { isLate, lateMinutes } for a submission at `submittedAt`.
export const lateness = (submittedAt, deadline) => {
  const late = Math.max(0, Math.ceil((new Date(submittedAt) - new Date(deadline)) / 60000));
  return { isLate: late > 0, lateMinutes: late };
};

const round2 = (n) => Math.round(n * 100) / 100;

// A line's hours: hoursSpent when given (> 0), else from its start and end
// times. Report total: the sum.
export const lineHours = (line) => {
  const given = Number(line?.hoursSpent);
  if (Number.isFinite(given) && given > 0) return round2(given);
  if (line?.startTime && line?.endTime) {
    const ms = new Date(line.endTime) - new Date(line.startTime);
    if (Number.isFinite(ms) && ms > 0) return round2(ms / 3600000);
  }
  return 0;
};

export const computeHours = (lines = []) => {
  const hours = lines.map(lineHours);
  return { lines: hours, total: round2(hours.reduce((sum, h) => sum + h, 0)) };
};

export const assertDayHours = (total) => {
  if (total > MAX_DAY_HOURS) throw fail(400, `The hours in one report add up to ${total}; at most ${MAX_DAY_HOURS}.`);
};

// The report date: valid (checked by the caller) and not in the future.
export const assertReportDate = (reportDate, today) => {
  if (reportDate > today) throw fail(400, "Report date must be valid and cannot be in the future.");
};

// Whether the owner may change the report now. A draft or a report sent
// back for revision can be changed on any later day too.
export const assertCanEdit = ({ report, employee }) => {
  if (String(report.employee?._id || report.employee) !== String(employee?._id)) throw fail(404, "Report not found.");
  if (!EDITABLE_STATUSES.includes(report.overallStatus)) throw fail(403, "This DAR cannot currently be edited.");
};

// Submitting: at least one task line.
export const assertSubmittable = (lines) => {
  if (!Array.isArray(lines) || lines.length === 0) throw fail(400, "At least one task is required.");
};

// The submission fields for a report being submitted now: the first
// submission sets the deadline and late flag.
export const submissionFields = ({ report, now, deadlineTime }) => {
  if (report.firstSubmittedAt) return { submittedAt: now };
  const deadline = darDeadline(report.reportDate, deadlineTime);
  return { submittedAt: now, firstSubmittedAt: now, deadline, ...lateness(now, deadline) };
};

// Report-level text fields from a request body: { values, errors }. Only
// the fields sent are returned (an edit keeps the others).
export const reportTexts = (body = {}) => {
  const values = {};
  for (const [input, stored] of Object.entries(DAR_TEXT_FIELDS)) {
    const value = body[input] ?? (input !== stored ? body[stored] : undefined);
    if (value === undefined) continue;
    if (value !== null && typeof value !== "string") throw fail(400, `${input} must be text.`);
    const text = (value || "").trim();
    if (text.length > DAR_TEXT_MAX) throw fail(400, `${input} can't exceed ${DAR_TEXT_MAX} characters.`);
    values[stored] = text;
  }
  return values;
};

// --------------------------------------------------
// Review: one decision on the whole report, optional remarks per line.
// In scope (team or organisation), never on one's own report.
// --------------------------------------------------

export const REVIEWABLE_STATUSES = Object.freeze(["Submitted", "Under Review"]);
export const REVIEW_DECISIONS = Object.freeze(["approved", "rejected", "revision"]);

const OUTCOMES = {
  approved: { status: "Approved", action: "approved", lineStatus: "Approved" },
  rejected: { status: "Rejected", action: "rejected", lineStatus: "Rejected" },
  revision: { status: "Revision Required", action: "revision_requested", lineStatus: "Revision Required" },
};

export const reviewOutcome = (decision) => {
  const outcome = OUTCOMES[decision];
  if (!outcome) throw fail(400, "Decision must be approved, rejected or revision.");
  return outcome;
};

//   level: the reviewer's scope level; employeeIds: their scope (null = all)
export const assertCanReviewReport = ({ report, employee, level, employeeIds }) => {
  const owner = String(report.employee?._id || report.employee);
  if (employee && String(employee._id) === owner) throw fail(403, "You can't review, approve or rate your own record.");
  if (level === "own" || (employeeIds !== null && !(employeeIds || []).some((id) => String(id) === owner))) {
    throw fail(403, "You cannot review reports outside your reporting hierarchy.");
  }
  if (!REVIEWABLE_STATUSES.includes(report.overallStatus)) throw fail(409, "This DAR isn't waiting for a review.");
};

// A decision other than approval needs remarks (what to fix, or why).
export const assertReviewRemarks = (decision, remarks) => {
  if (decision !== "approved" && !remarks) throw fail(400, "Add remarks: what should change, or why it is rejected.");
};

// lineRemarks: [{ taskEntryId, remarks }] -> Map(id -> remarks); every id
// must be a line of the report.
export const lineRemarksMap = (lineRemarks, lines = []) => {
  if (lineRemarks === undefined || lineRemarks === null) return new Map();
  if (!Array.isArray(lineRemarks)) throw fail(400, "Line remarks must be a list.");
  const ids = new Set(lines.map((line) => String(line._id)));
  const out = new Map();
  for (const item of lineRemarks) {
    const key = String(item?.taskEntryId || "");
    if (!ids.has(key)) throw fail(400, "A line remark refers to a line that isn't in this report.");
    if (typeof item.remarks !== "string" || item.remarks.trim().length > 1000) throw fail(400, "Line remarks must be text of at most 1000 characters.");
    if (item.remarks.trim()) out.set(key, item.remarks.trim());
  }
  return out;
};

// --------------------------------------------------
// Attachments: the owner adds files while the report isn't decided
// (draft, submitted, revision); removes their own while it is editable.
// Anyone who can see the report downloads them.
// --------------------------------------------------

export const MAX_DAR_ATTACHMENTS = 10;
const ATTACHABLE_STATUSES = ["Draft", "Submitted", "Revision Required"];

export const assertCanAttachToReport = ({ report, employee }) => {
  if (String(report.employee?._id || report.employee) !== String(employee?._id)) throw fail(403, "Only the employee who wrote the report adds files to it.");
  if (!ATTACHABLE_STATUSES.includes(report.overallStatus)) throw fail(400, "Files can't be added once the report is decided.");
  if ((report.attachments || []).filter((file) => !file.removedAt).length >= MAX_DAR_ATTACHMENTS) {
    throw fail(400, `At most ${MAX_DAR_ATTACHMENTS} files per report.`);
  }
};

export const assertCanRemoveFromReport = ({ report, attachment, user }) => {
  if (!attachment || attachment.removedAt) throw fail(404, "File not found");
  if (String(attachment.uploadedBy) !== String(user?._id)) throw fail(403, "Only whoever added a file removes it.");
  if (!EDITABLE_STATUSES.includes(report.overallStatus)) throw fail(400, "Files can be removed only while the report is a draft or sent back for revision.");
};

// Approved leave days for the expectation: Map(date -> "full" | "half").
// leaves: [{ startDate: Date, endDate: Date, dayType }]
export const leaveDayMap = (leaves = [], from, to) => {
  const days = new Map();
  for (const leave of leaves) {
    let date = new Date(leave.startDate).toISOString().slice(0, 10);
    const end = new Date(leave.endDate).toISOString().slice(0, 10);
    if (date < from) date = from;
    const stop = end < to ? end : to;
    for (; date <= stop; date = addDays(date, 1)) {
      const kind = leave.dayType === "HalfDay" ? "half" : "full";
      if (days.get(date) !== "full") days.set(date, kind);
    }
  }
  return days;
};

// Whether a DAR is expected from the employee on `date`.
//   calendar: workCalendar.makeCalendar result; leaveDays: leaveDayMap;
//   joiningDate / exitDate: "YYYY-MM-DD" or empty
export const isDarExpected = ({ date, calendar, leaveDays = new Map(), joiningDate = "", exitDate = "" }) => {
  if (joiningDate && date < joiningDate) return false;
  if (exitDate && date > exitDate) return false;
  if (calendar && !calendar.isWorkingDay(date)) return false;
  return leaveDays.get(date) !== "full";
};

// The DAR status of one day for one employee.
//   report: the DailyReport of that day or null; now: Date
// "not_expected" | "approved" | "submitted" | "revision" | "rejected" |
// "draft" | "missing" (past the deadline, nothing submitted) | "due"
export const dayStatus = ({ expected, report, deadline, now }) => {
  if (report && report.overallStatus !== "Draft") {
    if (report.overallStatus === "Approved") return "approved";
    if (report.overallStatus === "Revision Required") return "revision";
    if (report.overallStatus === "Rejected") return "rejected";
    return "submitted";
  }
  if (!expected) return "not_expected";
  if (now > deadline) return "missing";
  return report ? "draft" : "due";
};
