// Birthdays and work anniversaries, worked out on request (no scheduled
// job). Pure: dates in, plain objects out. Business days are IST
// (shared/utils/time.js); stored dates are read as the IST calendar day.
//
// Privacy: a birthday is only ever given as the day it falls on in the
// range (this year's date); never the birth year, the full date or the age.
// A hidden birthday is left out for everyone but the person themselves.
//
// 29 February: in a year without one, the day is kept on 28 February.
import { todayStr } from "../../../shared/utils/time.js";

const pad = (n) => String(n).padStart(2, "0");

export const isLeapYear = (year) => (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;

// { year, month, day } of a stored date (Date or YYYY-MM-DD), as the IST
// calendar day; null when there is none.
export const istParts = (value) => {
  if (!value) return null;
  const str = typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : todayStr(new Date(value));
  if (!/^\d{4}-\d{2}-\d{2}$/.test(str)) return null;
  const [year, month, day] = str.split("-").map(Number);
  return { year, month, day };
};

// The date (YYYY-MM-DD) a month/day falls on in `year`.
export const occurrenceIn = (year, month, day) => {
  const d = month === 2 && day === 29 && !isLeapYear(year) ? 28 : day;
  return `${year}-${pad(month)}-${pad(d)}`;
};

export const addDays = (date, days) => {
  const [y, m, d] = date.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + days));
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
};

export const daysBetween = (from, to) => {
  const ms = (s) => {
    const [y, m, d] = s.split("-").map(Number);
    return Date.UTC(y, m - 1, d);
  };
  return Math.round((ms(to) - ms(from)) / 86400000);
};

// Every date in [from, to] a month/day falls on (one per year in range).
const occurrencesBetween = (month, day, from, to) => {
  const out = [];
  for (let year = Number(from.slice(0, 4)); year <= Number(to.slice(0, 4)); year += 1) {
    const date = occurrenceIn(year, month, day);
    if (date >= from && date <= to) out.push({ year, date });
  }
  return out;
};

// employees: [{ _id, name, designation, department, dateOfBirth,
//   joiningDate, hideBirthday, hasPhoto?, company? }]. selfId: the signed-in
// person's employee id (sees their own hidden birthday, marked). Returns
// items sorted by date (employee: { _id, name, designation, department,
// hasPhoto }; never a date of birth, a file name or a path):
//   { kind: "birthday", date, employee, self?, hidden? }
//   { kind: "anniversary", date, years, company, employee, self? }
export const celebrationsBetween = ({ employees = [], from, to, selfId = null }) => {
  const items = [];
  for (const e of employees) {
    const self = selfId && String(e._id) === String(selfId);
    const who = { _id: String(e._id), name: e.name, designation: e.designation || "", department: e.department || "", hasPhoto: Boolean(e.hasPhoto) };
    const born = istParts(e.dateOfBirth);
    if (born && (!e.hideBirthday || self)) {
      for (const { date } of occurrencesBetween(born.month, born.day, from, to)) {
        items.push({ kind: "birthday", date, employee: who, ...(self ? { self: true } : {}), ...(self && e.hideBirthday ? { hidden: true } : {}) });
      }
    }
    const joined = istParts(e.joiningDate);
    if (joined) {
      for (const { year, date } of occurrencesBetween(joined.month, joined.day, from, to)) {
        const years = year - joined.year;
        if (years >= 1) items.push({ kind: "anniversary", date, years, company: e.company || "", employee: who, ...(self ? { self: true } : {}) });
      }
    }
  }
  const order = { birthday: 0, anniversary: 1 };
  return items.sort((a, b) => a.date.localeCompare(b.date) || order[a.kind] - order[b.kind] || a.employee.name.localeCompare(b.employee.name));
};

export const MAX_RANGE_DAYS = 62;
