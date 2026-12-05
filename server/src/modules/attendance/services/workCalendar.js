// Work calendar: which dates are working days for an employee.
//
//   weekly offs  from Company.workingDays (JavaScript weekday numbers,
//                0 = Sun ... 6 = Sat, set in Company Profile > Settings);
//                RULES.WEEKLY_OFF_DAYS when the employee has no company
//   holidays     active Holiday records that apply to the employee
//
// The pure part (makeCalendar and helpers) has no database access and is
// what attendance, leave and the tests use. loadCalendar / loadEmployeeCalendar
// fetch the inputs.

import Company from "../../organization/models/Company.js";
import Holiday from "../models/Holiday.js";
import { RULES, addDays } from "../../../shared/utils/rules.js";
import { dayOfWeek } from "../../../shared/utils/time.js";

const ALL_WEEKDAYS = [0, 1, 2, 3, 4, 5, 6];

// Working weekdays when nothing is configured: every day except
// RULES.WEEKLY_OFF_DAYS (Monday to Saturday).
export const DEFAULT_WORKING_DAYS = Object.freeze(
  ALL_WEEKDAYS.filter((day) => !RULES.WEEKLY_OFF_DAYS.includes(day))
);

// Company.workingDays, or the default when missing, empty or invalid.
export const workingDaysOf = (company) => {
  const days = Array.isArray(company?.workingDays)
    ? [...new Set(company.workingDays.map(Number))].filter((day) => ALL_WEEKDAYS.includes(day))
    : [];
  return days.length ? days.sort() : [...DEFAULT_WORKING_DAYS];
};

// Pure.
//   workingDays: weekday numbers that are working days
//   holidays:    [{ date: "YYYY-MM-DD", name, ... }] already filtered to
//                those that apply
// Returns helpers over "YYYY-MM-DD" strings.
export const makeCalendar = ({ workingDays = DEFAULT_WORKING_DAYS, holidays = [] } = {}) => {
  const working = new Set(workingDays);
  const holidayByDate = new Map();
  for (const holiday of holidays) {
    if (holiday?.date && !holidayByDate.has(holiday.date)) holidayByDate.set(holiday.date, holiday);
  }

  const isWeeklyOff = (date) => !working.has(dayOfWeek(date));
  const holidayOn = (date) => holidayByDate.get(date) || null;

  // "working" | "weekly_off" | "holiday". A holiday on a weekly off is
  // reported as the weekly off.
  const dayKind = (date) => {
    if (isWeeklyOff(date)) return "weekly_off";
    if (holidayByDate.has(date)) return "holiday";
    return "working";
  };

  return {
    workingDays: [...working].sort(),
    isWeeklyOff,
    holidayOn,
    dayKind,
    isWorkingDay: (date) => dayKind(date) === "working",
  };
};

// Working days from `from` to `to`, both "YYYY-MM-DD" and inclusive.
export const countWorkingDays = (calendar, from, to) => {
  let count = 0;
  for (let date = from; date <= to; date = addDays(date, 1)) {
    if (calendar.isWorkingDay(date)) count += 1;
  }
  return count;
};

// --------------------------------------------------
// Loading
// --------------------------------------------------

// Holidays in [from, to] that apply. Until holidays are scoped by company
// (step 2) every active holiday applies to everyone.
export const loadHolidays = async ({ from, to, session = null }) =>
  Holiday.find({ isActive: true, date: { $gte: from, $lte: to } })
    .select("date name type")
    .session(session)
    .lean();

// Calendar for a company (or none) over [from, to].
export const loadCalendar = async ({ companyId = null, from, to, session = null }) => {
  const [company, holidays] = await Promise.all([
    companyId ? Company.findById(companyId).select("workingDays").session(session).lean() : null,
    loadHolidays({ from, to, session }),
  ]);
  return makeCalendar({ workingDays: workingDaysOf(company), holidays });
};

// Calendar for an Employee document (or anything with .company).
export const loadEmployeeCalendar = async (employee, { from, to, session = null }) =>
  loadCalendar({ companyId: employee?.company?._id || employee?.company || null, from, to, session });

// Calendars for several employees over the same range: Map(employeeId -> calendar).
// One query for companies and one for holidays.
export const loadEmployeeCalendars = async (employees, { from, to }) => {
  const companyIds = [
    ...new Set(employees.map((employee) => String(employee.company?._id || employee.company || "")).filter(Boolean)),
  ];
  const [companies, holidays] = await Promise.all([
    companyIds.length ? Company.find({ _id: { $in: companyIds } }).select("workingDays").lean() : [],
    loadHolidays({ from, to }),
  ]);

  const byCompany = new Map(companies.map((company) => [String(company._id), company]));
  const cache = new Map();
  const calendars = new Map();

  for (const employee of employees) {
    const key = String(employee.company?._id || employee.company || "");
    if (!cache.has(key)) {
      cache.set(key, makeCalendar({ workingDays: workingDaysOf(byCompany.get(key)), holidays }));
    }
    calendars.set(String(employee._id), cache.get(key));
  }
  return calendars;
};
