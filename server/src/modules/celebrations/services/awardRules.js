// Awards: Employee of the Week, Month or Year. Pure rules.
//   week   Monday to Sunday (ISO week), key "2026-W50"
//   month  the calendar month, key "2026-12"
//   year   the calendar year, key "2026"
// The period is given as any date inside it; the server works out the rest.
import { badRequest, dateStr, oneOf, objectId, text } from "../../../shared/validation/inputs.js";
import { addDays } from "./celebrationRules.js";

export const AWARD_TYPES = Object.freeze(["week", "month", "year"]);
export const AWARD_TYPE_LABELS = Object.freeze({ week: "Employee of the Week", month: "Employee of the Month", year: "Employee of the Year" });
export const REASON_MAX = 300;
export const REASON_MIN = 5;
export const WITHDRAW_REASON_MAX = 300;

const pad = (n) => String(n).padStart(2, "0");
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

// ISO week number and its year for a YYYY-MM-DD.
const isoWeek = (date) => {
  const [y, m, d] = date.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  const day = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
  return { year: t.getUTCFullYear(), week: Math.ceil(((t - yearStart) / 86400000 + 1) / 7) };
};

const shortDay = (date) => {
  const [, m, d] = date.split("-").map(Number);
  return `${d} ${MONTHS[m - 1].slice(0, 3)}`;
};

// -> { periodKey, periodStart, periodEnd, periodLabel }
export const periodOf = (type, date) => {
  const [y, m, d] = date.split("-").map(Number);
  if (type === "week") {
    const weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay() || 7;
    const start = addDays(date, 1 - weekday);
    const end = addDays(start, 6);
    const { year, week } = isoWeek(date);
    return { periodKey: `${year}-W${pad(week)}`, periodStart: start, periodEnd: end, periodLabel: `Week ${week}, ${shortDay(start)} – ${shortDay(end)} ${end.slice(0, 4)}` };
  }
  if (type === "month") {
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    return { periodKey: `${y}-${pad(m)}`, periodStart: `${y}-${pad(m)}-01`, periodEnd: `${y}-${pad(m)}-${pad(last)}`, periodLabel: `${MONTHS[m - 1]} ${y}` };
  }
  return { periodKey: String(y), periodStart: `${y}-01-01`, periodEnd: `${y}-12-31`, periodLabel: String(y) };
};

// The checked body of a new award (or of an edit: partial = true, only
// what was sent). today: YYYY-MM-DD, to keep the period within reason.
export const parseAward = (body = {}, { partial = false, today }) => {
  const out = {};
  const employee = objectId(body.employee, { label: "Employee", required: !partial });
  if (employee !== undefined) out.employee = employee;
  const type = oneOf(body.type, AWARD_TYPES, { label: "Award", required: !partial });
  if (type !== undefined) out.type = type;
  const date = dateStr(body.date, { label: "Period", required: !partial });
  if (date !== undefined) {
    const year = Number(date.slice(0, 4));
    const thisYear = Number(today.slice(0, 4));
    if (year < thisYear - 5 || year > thisYear + 1) throw badRequest(`Period must be between ${thisYear - 5} and ${thisYear + 1}.`);
    out.date = date;
  }
  const reason = text(body.reason, { label: "Reason", max: REASON_MAX, min: REASON_MIN, required: !partial });
  if (reason !== undefined) {
    if (!reason) throw badRequest("Reason is required.");
    out.reason = reason;
  }
  if (partial && !Object.keys(out).length) throw badRequest("Nothing to change.");
  return out;
};

// An award is current from the first to the last day of its period.
export const isCurrent = (award, today) => award.status === "active" && award.periodStart <= today && today <= award.periodEnd;
