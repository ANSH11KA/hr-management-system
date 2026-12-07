// Work calendar: which dates are working days for an employee.
//
//   weekly offs  from Company.workingDays (JavaScript weekday numbers,
//                0 = Sun ... 6 = Sat, set in Company Profile > Settings);
//                RULES.WEEKLY_OFF_DAYS when the employee has no company
//   holidays     active Holiday records of the employee's company, either
//                company-wide or limited to the employee's Location or its
//                state; an optional holiday only once the employee chose
//                it (OptionalHolidayChoice)
//
// The pure part (makeCalendar and helpers) has no database access and is
// what attendance, leave and the tests use. loadCalendar / loadEmployeeCalendar
// fetch the inputs.

import Company from "../../organization/models/Company.js";
import Location from "../../organization/models/Location.js";
import Holiday, { OPTIONAL_HOLIDAY_TYPE } from "../models/Holiday.js";
import OptionalHolidayChoice from "../models/OptionalHolidayChoice.js";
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

const idOf = (value) => String(value?._id || value || "");

// Whether a holiday applies to an employee of `companyId` at location
// `locationId` in `state`. Pure.
//   - an optional holiday only when its id is in `chosen` (a Set of the
//     employee's chosen holiday ids), unless includeOptional (lists that
//     offer it to choose);
//   - a holiday without a company (created before holidays were scoped)
//     applies to everyone;
//   - otherwise the company must match; with no states and no locations it
//     applies company-wide, else the employee's location must be one of
//     `locations` or its state one of `states` (ignoring case). An employee
//     with no location gets only company-wide holidays.
export const holidayApplies = (
  holiday,
  { companyId = null, state = "", locationId = null, chosen = null, includeOptional = false } = {}
) => {
  if (holiday?.type === OPTIONAL_HOLIDAY_TYPE && !includeOptional && !chosen?.has(idOf(holiday._id))) return false;
  if (!holiday?.company) return true;
  if (!companyId || idOf(holiday.company) !== String(companyId)) return false;
  const states = (holiday.states || []).map(normaliseState).filter(Boolean);
  const locations = (holiday.locations || []).map(idOf).filter(Boolean);
  if (states.length === 0 && locations.length === 0) return true;
  if (locationId && locations.includes(idOf(locationId))) return true;
  return Boolean(state) && states.includes(normaliseState(state));
};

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
    .select("company date name type states locations")
    .session(session)
    .lean();

const locationStates = async (locationIds, session = null) => {
  const ids = [...new Set(locationIds.map(idOf).filter(Boolean))];
  if (!ids.length) return new Map();
  const locations = await Location.find({ _id: { $in: ids } }).select("address.state").session(session).lean();
  return new Map(locations.map((location) => [String(location._id), location.address?.state || ""]));
};

// Optional holidays chosen in [from, to]: Map(employeeId -> Set(holidayId)).
export const loadChosenHolidays = async (employeeIds, { from, to, session = null }) => {
  const ids = [...new Set(employeeIds.map(idOf).filter(Boolean))];
  const chosen = new Map(ids.map((id) => [id, new Set()]));
  if (!ids.length) return chosen;
  const choices = await OptionalHolidayChoice.find({ employee: { $in: ids }, status: "Chosen", date: { $gte: from, $lte: to } })
    .select("employee holiday")
    .session(session)
    .lean();
  for (const choice of choices) chosen.get(idOf(choice.employee))?.add(idOf(choice.holiday));
  return chosen;
};

// Runs the loaders in parallel, or one after another inside a transaction
// (its operations can't run in parallel: MongoDB refuses to start it
// twice).
const inOrderIfSession = async (session, loaders) => {
  if (!session) return Promise.all(loaders.map((load) => load()));
  const results = [];
  for (const load of loaders) results.push(await load());
  return results;
};

// Calendar for a company (or none), location and its state over [from, to].
//   chosen: the employee's chosen optional holiday ids (Set)
export const loadCalendar = async ({ companyId = null, state = "", locationId = null, chosen = null, from, to, session = null }) => {
  const [company, holidays] = await inOrderIfSession(session, [
    () => (companyId ? Company.findById(companyId).select("workingDays").session(session).lean() : null),
    () => loadHolidays({ companyIds: [companyId], from, to, session }),
  ]);
  return makeCalendar({
    workingDays: workingDaysOf(company),
    holidays: holidays.filter((holiday) => holidayApplies(holiday, { companyId, state, locationId, chosen })),
  });
};

// Calendar for an Employee document (uses ._id, .company and .locationId).
export const loadEmployeeCalendar = async (employee, { from, to, session = null }) => {
  const [states, chosen] = await inOrderIfSession(session, [
    () => locationStates([employee?.locationId], session),
    () => (employee?._id ? loadChosenHolidays([employee._id], { from, to, session }) : new Map()),
  ]);
  return loadCalendar({
    companyId: idOf(employee?.company) || null,
    state: states.get(idOf(employee?.locationId)) || "",
    locationId: idOf(employee?.locationId) || null,
    chosen: chosen.get(idOf(employee?._id)) || null,
    from,
    to,
    session,
  });
};

// Calendars for several employees over the same range: Map(employeeId -> calendar).
// Employees need ._id, .company and .locationId. Four queries in all.
export const loadEmployeeCalendars = async (employees, { from, to }) => {
  const companyIds = [...new Set(employees.map((employee) => idOf(employee.company)).filter(Boolean))];
  const [companies, holidays, states, chosenByEmployee] = await Promise.all([
    companyIds.length ? Company.find({ _id: { $in: companyIds } }).select("workingDays").lean() : [],
    loadHolidays({ companyIds, from, to }),
    locationStates(employees.map((employee) => employee.locationId)),
    loadChosenHolidays(
      employees.map((employee) => employee._id),
      { from, to }
    ),
  ]);

  const byCompany = new Map(companies.map((company) => [String(company._id), company]));
  const cache = new Map();
  const calendars = new Map();

  for (const employee of employees) {
    const companyId = idOf(employee.company);
    const locationId = idOf(employee.locationId) || null;
    const state = states.get(locationId || "") || "";
    const chosen = chosenByEmployee.get(idOf(employee._id)) || new Set();
    const key = `${companyId}|${locationId}|${normaliseState(state)}|${[...chosen].sort().join(",")}`;
    if (!cache.has(key)) {
      cache.set(
        key,
        makeCalendar({
          workingDays: workingDaysOf(byCompany.get(companyId)),
          holidays: holidays.filter((holiday) => holidayApplies(holiday, { companyId, state, locationId, chosen })),
        })
      );
    }
    calendars.set(String(employee._id), cache.get(key));
  }
  return calendars;
};
