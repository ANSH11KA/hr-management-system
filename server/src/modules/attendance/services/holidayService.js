import mongoose from "mongoose";

import Holiday, { HOLIDAY_TYPES } from "../models/Holiday.js";
import Company from "../../organization/models/Company.js";
import Location from "../../organization/models/Location.js";
import { hasPermission } from "../../users/services/permissionService.js";
import { isValidDateStr, todayStr } from "../../../shared/utils/time.js";
import { holidayApplies } from "./workCalendar.js";

// Holidays: HR (holiday.manage) creates and edits them per company;
// everyone else reads the ones that apply to them.

export const MANAGE_PERMISSION = "holiday.manage";

const httpError = (statusCode, message, fields) =>
  Object.assign(new Error(message), { statusCode, ...(fields ? { fields } : {}) });

const fieldErrors = (fields) => {
  const messages = Object.values(fields);
  return httpError(400, messages.length === 1 ? messages[0] : `Please fix ${messages.length} fields.`, fields);
};

const isId = (value) => mongoose.isValidObjectId(value) && String(value).length === 24;
const text = (value) => (typeof value === "string" ? value.trim() : "");

// Validate a create or update body. Pure.
// Returns the values to store; throws a 400 with per-field messages.
export const validateHolidayInput = (body = {}) => {
  const errors = {};

  const name = text(body.name);
  if (!name) errors.name = "Enter the holiday name.";
  else if (name.length > 150) errors.name = "Name must not exceed 150 characters.";

  const date = text(body.date);
  if (!isValidDateStr(date)) errors.date = "Enter a valid date.";

  const type = body.type ?? "Company";
  if (!HOLIDAY_TYPES.includes(type)) errors.type = "Select a valid holiday type.";

  const company = body.company;
  if (!isId(company)) errors.company = "Select the company.";

  let states = [];
  if (body.states !== undefined && body.states !== null) {
    if (!Array.isArray(body.states) || body.states.some((state) => typeof state !== "string")) {
      errors.states = "States must be a list of names.";
    } else {
      const seen = new Set();
      for (const raw of body.states) {
        const state = raw.trim();
        if (!state || seen.has(state.toLowerCase())) continue;
        if (state.length > 100) {
          errors.states = "A state name must not exceed 100 characters.";
          break;
        }
        seen.add(state.toLowerCase());
        states.push(state);
      }
      if (states.length > 40) errors.states = "Choose at most 40 states.";
    }
  }

  const description = text(body.description);
  if (description.length > 500) errors.description = "Description must not exceed 500 characters.";

  const isActive = body.isActive === undefined ? true : body.isActive;
  if (typeof isActive !== "boolean") errors.isActive = "Active must be true or false.";

  if (Object.keys(errors).length) throw fieldErrors(errors);
  return { name, date, type, company, states, description, isActive };
};

const assertCompany = async (companyId) => {
  if (!(await Company.exists({ _id: companyId }))) throw fieldErrors({ company: "The company was not found." });
};

const saveOrConflict = async (work) => {
  try {
    return await work();
  } catch (error) {
    if (error.code === 11000) {
      // The pre-migration index allowed one holiday per date in total.
      if (!error.keyPattern?.company) {
        throw httpError(409, "Another holiday already uses this date. Ask an administrator to run `npm run migrate:holidays`.");
      }
      throw fieldErrors({ name: "This company already has a holiday with this name on this date." });
    }
    throw error;
  }
};

const POPULATE_COMPANY = { path: "company", select: "name" };

const yearRange = (year) => ({ $gte: `${year}-01-01`, $lte: `${year}-12-31` });

// GET /holidays?year=2026[&company=ID][&status=active|inactive|all]
// Managers of holidays see every company's holidays (filterable).
// Everyone else sees their own company's active holidays that apply to
// their location's state.
export const listHolidays = async ({ user, employee, query = {} }) => {
  const year = /^\d{4}$/.test(String(query.year || "")) ? Number(query.year) : Number(todayStr().slice(0, 4));
  const canManage = await hasPermission(user._id, MANAGE_PERMISSION);

  if (canManage) {
    const filter = { date: yearRange(year) };
    if (query.company) {
      if (!isId(query.company)) throw httpError(400, "Invalid company.");
      filter.company = query.company;
    }
    const status = query.status || "all";
    if (status === "active") filter.isActive = true;
    else if (status === "inactive") filter.isActive = false;
    else if (status !== "all") throw httpError(400, "Status must be active, inactive or all.");

    const items = await Holiday.find(filter).populate(POPULATE_COMPANY).sort({ date: 1, name: 1 }).lean();
    return { year, canManage, items };
  }

  if (!employee?.company) return { year, canManage, items: [] };

  const location = employee.locationId
    ? await Location.findById(employee.locationId).select("address.state").lean()
    : null;
  const scope = { companyId: employee.company, state: location?.address?.state || "" };

  const items = await Holiday.find({
    date: yearRange(year),
    isActive: true,
    $or: [{ company: employee.company }, { company: null }],
  })
    .populate(POPULATE_COMPANY)
    .sort({ date: 1, name: 1 })
    .lean();

  return {
    year,
    canManage,
    state: scope.state,
    items: items.filter((holiday) => holidayApplies(holiday, scope)),
  };
};

export const createHoliday = async (body, userId) => {
  const values = validateHolidayInput(body);
  await assertCompany(values.company);
  const holiday = await saveOrConflict(() => Holiday.create({ ...values, createdBy: userId, updatedBy: userId }));
  return Holiday.findById(holiday._id).populate(POPULATE_COMPANY).lean();
};

export const updateHoliday = async (id, body, userId) => {
  if (!isId(id)) throw httpError(400, "Invalid holiday.");
  const holiday = await Holiday.findById(id);
  if (!holiday) throw httpError(404, "Holiday not found.");

  const values = validateHolidayInput({
    name: holiday.name,
    date: holiday.date,
    type: holiday.type,
    company: holiday.company ? String(holiday.company) : undefined,
    states: holiday.states,
    description: holiday.description,
    isActive: holiday.isActive,
    ...body,
  });
  await assertCompany(values.company);

  Object.assign(holiday, values, { updatedBy: userId });
  await saveOrConflict(() => holiday.save());
  return Holiday.findById(holiday._id).populate(POPULATE_COMPANY).lean();
};

export const deleteHoliday = async (id) => {
  if (!isId(id)) throw httpError(400, "Invalid holiday.");
  const deleted = await Holiday.findByIdAndDelete(id);
  if (!deleted) throw httpError(404, "Holiday not found.");
  return { deleted: true };
};
