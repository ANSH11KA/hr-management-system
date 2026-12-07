// Employment lifecycle. Pure: no database access.
//
//   probation --confirm--> confirmed --start_notice--> notice_period --exit--> exited
//       |  ^                                ^   |
//       |  '--extend_probation              |   '--withdraw_notice--> back to probation / confirmed
//       '--start_notice / exit -------------'
//
//   exited --rejoin--> probation / confirmed   (a new stint: the old one
//   is kept in employment.previousStints, joiningDate becomes the rejoin
//   date, the exit fields are cleared and the login is turned back on)
//
// Employee.employment holds the stage, its dates and the history of HR
// actions. employmentStatus stays the coarse "working or not" field the
// rest of the system reads (active / probation / inactive): confirm sets
// "active", exit sets "inactive" (every exit type; the type is kept here),
// and notice period leaves it alone, so someone serving notice is still
// working everywhere else.
//
// Exit takes effect on the last working day: HR puts the employee on
// notice with that date, and may record the exit only on or after it.
// Dates are business dates "YYYY-MM-DD" (IST).

import { addDays } from "../../../shared/utils/rules.js";
import { isValidDateStr } from "../../../shared/utils/time.js";

export const LIFECYCLE_STAGES = Object.freeze(["probation", "confirmed", "notice_period", "exited"]);

export const EXIT_TYPES = Object.freeze(["resignation", "termination", "retirement", "contract_end", "absconding", "other"]);

export const LIFECYCLE_ACTIONS = Object.freeze(["confirm", "extend_probation", "start_notice", "withdraw_notice", "exit", "rejoin"]);

const LEFT_STATUSES = ["inactive", "terminated"];

const httpError = (statusCode, message, fields) =>
  Object.assign(new Error(message), { statusCode, ...(fields ? { fields } : {}) });

// "YYYY-MM-DD" plus whole months, clamped to the month's last day
// (31 Jan + 1 month = 28/29 Feb).
export const addMonths = (date, months) => {
  const [year, month, day] = date.split("-").map(Number);
  const target = new Date(Date.UTC(year, month - 1 + months, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(day, lastDay));
  return target.toISOString().slice(0, 10);
};

// Stage of an employee, also for records from before lifecycles existed
// or whose employmentStatus was edited directly: a left status always
// means exited; otherwise the stored stage, else probation / confirmed
// from employmentStatus.
export const stageOf = (employee) => {
  const status = employee?.employmentStatus;
  if (LEFT_STATUSES.includes(status)) return "exited";
  const stored = employee?.employment?.stage;
  if (stored && stored !== "exited") return stored;
  return status === "probation" ? "probation" : "confirmed";
};

// employmentStatus and employment for a new hire.
export const initialEmployment = ({ joiningDate, probationMonths = 0 }) => {
  const months = Number(probationMonths) || 0;
  if (months > 0) {
    return {
      employmentStatus: "probation",
      employment: { stage: "probation", probationEndDate: addMonths(joiningDate, months), history: [] },
    };
  }
  return {
    employmentStatus: "active",
    employment: { stage: "confirmed", confirmationDate: joiningDate, history: [] },
  };
};

const text = (value) => (typeof value === "string" ? value.trim() : "");

const dateField = (body, name, label, errors, { required = true } = {}) => {
  const value = text(body[name]);
  if (!value) {
    if (required) errors[name] = `Enter the ${label}.`;
    return null;
  }
  if (!isValidDateStr(value)) {
    errors[name] = `Enter the ${label} as YYYY-MM-DD.`;
    return null;
  }
  return value;
};

const reasonField = (body, errors, { required }) => {
  const reason = text(body.reason);
  if (required && reason.length < 3) errors.reason = "Give the reason.";
  else if (reason.length > 1000) errors.reason = "Reason must not exceed 1000 characters.";
  return reason;
};

const fail = (errors) => {
  const messages = Object.values(errors);
  throw httpError(400, messages.length === 1 ? messages[0] : `Please fix ${messages.length} fields.`, errors);
};

const ACTION_LABELS = {
  confirm: "Confirm",
  extend_probation: "Extend probation",
  start_notice: "Start notice period",
  withdraw_notice: "Withdraw notice",
  exit: "Record exit",
  rejoin: "Rejoin",
};

const ALLOWED_FROM = {
  confirm: ["probation"],
  extend_probation: ["probation"],
  start_notice: ["probation", "confirmed"],
  withdraw_notice: ["notice_period"],
  exit: ["probation", "confirmed", "notice_period"],
  rejoin: ["exited"],
};

// What an HR action changes. Pure.
//   employee: { employmentStatus, joiningDate, originalJoiningDate
//               ("YYYY-MM-DD" or null), employment }
//   body: the action and its fields
// Returns { set, history, userActive, push } where `set` are Employee
// fields to $set (dotted paths), `history` the entry to push, userActive
// false / true / undefined (leave the login as it is), and `push` other
// arrays to append to ({ "employment.previousStints": stint }).
export const planLifecycleAction = ({ employee, body = {}, today, userId = null, now = new Date() }) => {
  const action = body.action;
  if (!LIFECYCLE_ACTIONS.includes(action)) throw httpError(400, "Unknown lifecycle action.");

  const from = stageOf(employee);
  if (!ALLOWED_FROM[action].includes(from)) {
    throw httpError(409, `${ACTION_LABELS[action]} isn't possible for an employee in ${from.replace("_", " ")}.`);
  }

  const employment = employee.employment || {};
  const joiningDate = employee.joiningDate || null;
  const errors = {};
  const set = {};
  let to = from;
  let effectiveDate = today;
  let userActive;
  const push = {};

  if (action === "confirm") {
    effectiveDate = dateField(body, "effectiveDate", "confirmation date", errors, { required: false }) || today;
    if (!errors.effectiveDate && joiningDate && effectiveDate < joiningDate) {
      errors.effectiveDate = "Confirmation can't be before the joining date.";
    }
    reasonField(body, errors, { required: false });
    if (Object.keys(errors).length) fail(errors);
    to = "confirmed";
    Object.assign(set, {
      employmentStatus: "active",
      "employment.stage": to,
      "employment.confirmationDate": effectiveDate,
    });
  }

  if (action === "extend_probation") {
    const until = dateField(body, "probationEndDate", "new probation end date", errors);
    if (until && until <= (employment.probationEndDate || today)) {
      errors.probationEndDate = "The new end date must be after the current one.";
    }
    reasonField(body, errors, { required: true });
    if (Object.keys(errors).length) fail(errors);
    effectiveDate = until;
    Object.assign(set, { employmentStatus: "probation", "employment.stage": "probation", "employment.probationEndDate": until });
  }

  if (action === "start_notice") {
    const noticeStartDate = dateField(body, "noticeStartDate", "notice start date", errors, { required: false }) || today;
    const lastWorkingDate = dateField(body, "lastWorkingDate", "last working day", errors);
    if (lastWorkingDate && !errors.noticeStartDate && lastWorkingDate < noticeStartDate) {
      errors.lastWorkingDate = "The last working day can't be before the notice start.";
    }
    if (lastWorkingDate && joiningDate && lastWorkingDate < joiningDate) {
      errors.lastWorkingDate = "The last working day can't be before the joining date.";
    }
    const exitType = text(body.exitType) || "resignation";
    if (!EXIT_TYPES.includes(exitType)) errors.exitType = "Select the exit type.";
    const reason = reasonField(body, errors, { required: true });
    if (Object.keys(errors).length) fail(errors);
    effectiveDate = noticeStartDate;
    to = "notice_period";
    Object.assign(set, {
      "employment.stage": to,
      // Where withdraw_notice returns to.
      "employment.stageBeforeNotice": from,
      "employment.noticeStartDate": noticeStartDate,
      "employment.lastWorkingDate": lastWorkingDate,
      "employment.exitType": exitType,
      "employment.exitReason": reason,
    });
  }

  if (action === "withdraw_notice") {
    reasonField(body, errors, { required: true });
    if (Object.keys(errors).length) fail(errors);
    to = employment.stageBeforeNotice === "probation" ? "probation" : "confirmed";
    Object.assign(set, {
      "employment.stage": to,
      "employment.stageBeforeNotice": null,
      "employment.noticeStartDate": null,
      "employment.lastWorkingDate": null,
      "employment.exitType": null,
      "employment.exitReason": "",
    });
  }

  if (action === "exit") {
    // From notice: the recorded last working day unless HR gives another.
    const lastWorkingDate =
      dateField(body, "lastWorkingDate", "last working day", errors, { required: from !== "notice_period" }) ||
      (errors.lastWorkingDate ? null : employment.lastWorkingDate || null);
    if (!lastWorkingDate && !errors.lastWorkingDate) errors.lastWorkingDate = "Enter the last working day.";
    if (lastWorkingDate && lastWorkingDate > today) {
      errors.lastWorkingDate = `The exit can be recorded from ${lastWorkingDate}, the last working day. Until then the employee is on notice.`;
    }
    if (lastWorkingDate && joiningDate && lastWorkingDate < joiningDate) {
      errors.lastWorkingDate = "The last working day can't be before the joining date.";
    }
    const exitType = text(body.exitType) || employment.exitType || "resignation";
    if (!EXIT_TYPES.includes(exitType)) errors.exitType = "Select the exit type.";
    const reason = reasonField(body, errors, { required: !employment.exitReason }) || employment.exitReason || "";
    if (Object.keys(errors).length) fail(errors);
    effectiveDate = lastWorkingDate;
    to = "exited";
    userActive = false;
    Object.assign(set, {
      employmentStatus: "inactive",
      "employment.stage": to,
      "employment.lastWorkingDate": lastWorkingDate,
      // The first day the person no longer works here.
      "employment.exitDate": addDays(lastWorkingDate, 1),
      "employment.exitType": exitType,
      "employment.exitReason": reason,
    });
  }

  if (action === "rejoin") {
    const rejoinDate = dateField(body, "rejoinDate", "rejoining date", errors);
    // Recorded on or after the day, like an exit, so the login isn't back
    // before the person is.
    if (rejoinDate && rejoinDate > today) {
      errors.rejoinDate = `The rejoining can be recorded from ${rejoinDate}, the first day back.`;
    }
    const lastDay = employment.lastWorkingDate || (employment.exitDate ? addDays(employment.exitDate, -1) : null);
    if (rejoinDate && lastDay && rejoinDate <= lastDay) {
      errors.rejoinDate = `The rejoining date must be after the last working day (${lastDay}).`;
    }
    const stage = text(body.stage) || "probation";
    if (!["probation", "confirmed"].includes(stage)) errors.stage = "Choose probation or confirmed.";
    let probationEndDate = null;
    if (stage === "probation") {
      probationEndDate = dateField(body, "probationEndDate", "probation end date", errors);
      if (probationEndDate && rejoinDate && probationEndDate <= rejoinDate) {
        errors.probationEndDate = "Probation must end after the rejoining date.";
      }
    }
    reasonField(body, errors, { required: true });
    if (Object.keys(errors).length) fail(errors);

    effectiveDate = rejoinDate;
    to = stage;
    userActive = true;
    push["employment.previousStints"] = {
      joiningDate,
      lastWorkingDate: employment.lastWorkingDate || null,
      exitDate: employment.exitDate || null,
      exitType: employment.exitType || null,
      exitReason: employment.exitReason || "",
    };
    Object.assign(set, {
      employmentStatus: stage === "probation" ? "probation" : "active",
      // The first joining date is kept (set at the first rejoin, then
      // unchanged); joiningDate starts the new stint, and EL credits and
      // the LOP feed count from it.
      originalJoiningDate: employee.originalJoiningDate || joiningDate,
      joiningDate: rejoinDate,
      "employment.stage": stage,
      "employment.probationEndDate": probationEndDate,
      "employment.confirmationDate": stage === "confirmed" ? rejoinDate : null,
      "employment.stageBeforeNotice": null,
      "employment.noticeStartDate": null,
      "employment.lastWorkingDate": null,
      "employment.exitDate": null,
      "employment.exitType": null,
      "employment.exitReason": "",
    });
  }

  const history = {
    action,
    fromStage: from,
    toStage: to,
    effectiveDate,
    reason: text(body.reason),
    by: userId,
    at: now,
  };

  return { set, history, userActive, push };
};

// Lifecycle as the client shows it.
export const lifecycleView = (employee) => ({
  stage: stageOf(employee),
  ...(employee?.employment || {}),
  joiningDate: employee?.joiningDate || null,
  originalJoiningDate: employee?.originalJoiningDate || null,
  history: [...(employee?.employment?.history || [])].reverse(),
  actions: LIFECYCLE_ACTIONS.filter((action) => ALLOWED_FROM[action].includes(stageOf(employee))),
});
