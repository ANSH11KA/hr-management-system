// Work calendar: which dates are working days for an employee.
//
//   weekly offs  from Company.workingDays (JavaScript weekday numbers,
//                0 = Sun ... 6 = Sat, set in Company Profile > Settings);
//                RULES.WEEKLY_OFF_DAYS when the employee has no company
//   holidays     active Holiday records of the employee's company, either
//                company-wide or for the state of the employee's Location
//
// The pure part (makeCalendar and helpers) has no database access and is
// what attendance, leave and the tests use. loadCalendar / loadEmployeeCalendar
// fetch the inputs.

import Company from "../../organization/models/Company.js";
import Location from "../../organization/models/Location.js";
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
// Holiday scope
// --------------------------------------------------

const normaliseState = (value) => String(value || "").trim().toLowerCase();

// Whether a holiday applies to an employee of `companyId` working in
// `state`. Pure.
//   - a holiday without a company (created before holidays were scoped)
//     applies to everyone;
//   - otherwise the company must match, and if `states` is set the
//     employee's location state must be one of them (ignoring case). An
//     employee with no location state gets only company-wide holidays.
export const holidayApplies = (holiday, { companyId = null, state = "" } = {}) => {
  if (!holiday?.company) return true;
  if (!companyId || String(holiday.company?._id || holiday.company) !== String(companyId)) return false;
  const states = (holiday.states || []).map(normaliseState).filter(Boolean);
  if (states.length === 0) return true;
  return states.includes(normaliseState(state));
};

const idOf = (value) => String(value?._id || value || "");

// --------------------------------------------------
// Loading
// --------------------------------------------------

// Active holidays in [from, to] for these companies (plus unscoped ones).
export const loadHolidays = async ({ companyIds = [], from, to, session = null }) =>
  Holiday.find({
    isActive: true,
    date: { $gte: from, $lte: to },
    $or: [{ company: { $in: companyIds.filter(Boolean) } }, { company: null }, { company: { $exists: false } }],
  })
    .select("company date name type states")
    .session(session)
    .lean();

const locationStates = async (locationIds, session = null) => {
  const ids = [...new Set(locationIds.map(idOf).filter(Boolean))];
  if (!ids.length) return new Map();
  const locations = await Location.find({ _id: { $in: ids } }).select("address.state").session(session).lean();
  return new Map(locations.map((location) => [String(location._id), location.address?.state || ""]));
};

// Calendar for a company (or none) and location state over [from, to].
export const loadCalendar = async ({ companyId = null, state = "", from, to, session = null }) => {
  const [company, holidays] = await Promise.all([
    companyId ? Company.findById(companyId).select("workingDays").session(session).lean() : null,
    loadHolidays({ companyIds: [companyId], from, to, session }),
  ]);
  return makeCalendar({
    workingDays: workingDaysOf(company),
    holidays: holidays.filter((holiday) => holidayApplies(holiday, { companyId, state })),
  });
};

// Calendar for an Employee document (uses .company and .locationId).
export const loadEmployeeCalendar = async (employee, { from, to, session = null }) => {
  const states = await locationStates([employee?.locationId], session);
  return loadCalendar({
    companyId: idOf(employee?.company) || null,
    state: states.get(idOf(employee?.locationId)) || "",
    from,
    to,
    session,
  });
};

// Calendars for several employees over the same range: Map(employeeId -> calendar).
// Employees need .company and .locationId. Three queries in all.
export const loadEmployeeCalendars = async (employees, { from, to }) => {
  const companyIds = [...new Set(employees.map((employee) => idOf(employee.company)).filter(Boolean))];
  const [companies, holidays, states] = await Promise.all([
    companyIds.length ? Company.find({ _id: { $in: companyIds } }).select("workingDays").lean() : [],
    loadHolidays({ companyIds, from, to }),
    locationStates(employees.map((employee) => employee.locationId)),
  ]);

  const byCompany = new Map(companies.map((company) => [String(company._id), company]));
  const cache = new Map();
  const calendars = new Map();

  for (const employee of employees) {
    const companyId = idOf(employee.company);
    const state = states.get(idOf(employee.locationId)) || "";
    const key = `${companyId}|${normaliseState(state)}`;
    if (!cache.has(key)) {
      cache.set(
        key,
        makeCalendar({
          workingDays: workingDaysOf(byCompany.get(companyId)),
          holidays: holidays.filter((holiday) => holidayApplies(holiday, { companyId, state })),
        })
      );
    }
    calendars.set(String(employee._id), cache.get(key));
  }
  return calendars;
};
