// Celebrations (birthdays, work anniversaries) for the dashboard card and
// calendar, and the person's own "hide my birthday" switch. Rules and the
// privacy promise: celebrationRules.js.
import Employee from "../../employees/models/Employee.js";
import { employeeName } from "../../employees/services/audienceEmployees.js";
import { todayStr } from "../../../shared/utils/time.js";
import { badRequest, bool, dateStr } from "../../../shared/validation/inputs.js";
import { MAX_RANGE_DAYS, addDays, celebrationsBetween, daysBetween } from "./celebrationRules.js";

export const ACTIVE_STATUSES = ["active", "probation"];
export const UPCOMING_DAYS = 7;

// from/to (YYYY-MM-DD, optional): default today and the next 7 days.
export const parseRange = (query = {}, today = todayStr()) => {
  const from = dateStr(query.from, { label: "From" }) || today;
  const to = dateStr(query.to, { label: "To" }) || addDays(from, UPCOMING_DAYS);
  if (to < from) throw badRequest("To must be on or after From.");
  if (daysBetween(from, to) > MAX_RANGE_DAYS) throw badRequest(`Ask for at most ${MAX_RANGE_DAYS} days at a time.`);
  return { from, to };
};

export const listCelebrations = async ({ query, employee, today = todayStr() }) => {
  const { from, to } = parseRange(query, today);
  const rows = await Employee.find(
    { employmentStatus: { $in: ACTIVE_STATUSES } },
    { "personal.firstName": 1, "personal.lastName": 1, "personal.dateOfBirth": 1, "personal.hideBirthday": 1, joiningDate: 1, designation: 1, department: 1, employeeId: 1 }
  ).lean();
  const employees = rows.map((e) => ({
    _id: e._id,
    name: employeeName(e),
    designation: e.designation,
    department: e.department,
    dateOfBirth: e.personal?.dateOfBirth || null,
    joiningDate: e.joiningDate || null,
    hideBirthday: Boolean(e.personal?.hideBirthday),
  }));
  const items = celebrationsBetween({ employees, from, to, selfId: employee?._id });
  const me = employee
    ? { hideBirthday: Boolean(employee.personal?.hideBirthday), hasBirthday: Boolean(employee.personal?.dateOfBirth) }
    : null;
  return { from, to, today, items, me };
};

export const setMyBirthdayVisibility = async ({ employee, body = {} }) => {
  const hideBirthday = bool(body.hideBirthday, { label: "Hide my birthday" });
  if (hideBirthday === undefined) throw badRequest("Hide my birthday is required.");
  await Employee.updateOne({ _id: employee._id }, { $set: { "personal.hideBirthday": hideBirthday } });
  return { hideBirthday };
};
