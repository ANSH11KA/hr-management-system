import mongoose from "mongoose";

import Holiday, { HOLIDAY_TYPES, OPTIONAL_HOLIDAY_TYPE } from "../models/Holiday.js";
import Attendance from "../models/Attendance.js";
import OptionalHolidayChoice from "../models/OptionalHolidayChoice.js";
import Company from "../../organization/models/Company.js";
import Location from "../../organization/models/Location.js";
import LeaveRequest from "../../leave/models/LeaveRequest.js";
import { hasPermission } from "../../users/services/permissionService.js";
import { isValidDateStr, todayStr } from "../../../shared/utils/time.js";
import { assertCanChoose, assertCanWithdraw, quotaOf } from "./optionalHolidayRules.js";
import { holidayApplies } from "./workCalendar.js";

// Holidays: HR (holiday.manage) creates and edits them per company;
// everyone else reads the ones that apply to them.
//
// One holiday for several companies (POST with companyIds[]): one record
// per company, created in one transaction and sharing a groupId (see the
// model). A company that already has a clashing holiday that day is
// skipped, not failed: the answer says which were created and which were
// skipped. Only active companies can be picked. Edit and delete act on one
// company's record (scope "one", the default) or the whole group (scope
// "group"). The single `company` body of older clients works as before.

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

  let locations = [];
  if (body.locations !== undefined && body.locations !== null) {
    if (!Array.isArray(body.locations) || body.locations.some((id) => !isId(id))) {
      errors.locations = "Locations must be a list of locations.";
    } else {
      locations = [...new Set(body.locations.map(String))];
      if (locations.length > 200) errors.locations = "Choose at most 200 locations.";
    }
  }

  const description = text(body.description);
  if (description.length > 500) errors.description = "Description must not exceed 500 characters.";

  const isActive = body.isActive === undefined ? true : body.isActive;
  if (typeof isActive !== "boolean") errors.isActive = "Active must be true or false.";

  if (Object.keys(errors).length) throw fieldErrors(errors);
  return { name, date, type, company, states, locations, description, isActive };
};

const assertCompany = async (companyId) => {
  if (!(await Company.exists({ _id: companyId }))) throw fieldErrors({ company: "The company was not found." });
};

// A holiday's locations must be its company's own.
const assertLocationsOf = async (companyId, locations = []) => {
  if (!locations.length) return;
  const found = await Location.countDocuments({ _id: { $in: locations }, company: companyId });
  if (found !== locations.length) throw fieldErrors({ locations: "Pick locations of the holiday's company." });
};

const LOCATIONS_NEED_ONE_COMPANY = "Limit a holiday to locations only when it is for one company; use states for several.";

export const MAX_GROUP_COMPANIES = 200;

// The companies of a create request. Pure.
//   companyIds: [id, ...]  (new clients; may hold a single id)
//   company:    id         (older clients) -> legacy: true
// -> { companyIds, legacy, error }
export const readCompanyIds = (body = {}) => {
  if (body.companyIds === undefined && body.company !== undefined) {
    return { companyIds: [body.company], legacy: true, error: "" };
  }
  if (!Array.isArray(body.companyIds)) return { companyIds: [], legacy: false, error: "Select at least one company." };
  const ids = [...new Set(body.companyIds.map((id) => (typeof id === "string" ? id.trim() : id)).filter(Boolean).map(String))];
  if (!ids.length) return { companyIds: [], legacy: false, error: "Select at least one company." };
  if (ids.some((id) => !isId(id))) return { companyIds: [], legacy: false, error: "One of the selected companies is invalid." };
  if (ids.length > MAX_GROUP_COMPANIES) return { companyIds: [], legacy: false, error: `Select at most ${MAX_GROUP_COMPANIES} companies.` };
  return { companyIds: ids, legacy: false, error: "" };
};

// Whether two holidays' states reach any of the same employees. Pure.
// An empty list means every location of the company.
export const statesOverlap = (a = [], b = []) => {
  if (!a.length || !b.length) return true;
  const set = new Set(a.map((state) => state.toLowerCase()));
  return b.some((state) => set.has(state.toLowerCase()));
};

// Whether two holidays' limits (states and locations) may reach any of the
// same employees. Pure. No limits: everyone. Both by states only, or both
// by locations only: they overlap when they share one. A mix of states
// and locations is taken to overlap (a location may be in the state).
export const limitsOverlap = (a = {}, b = {}) => {
  const statesA = a.states || [];
  const statesB = b.states || [];
  const locationsA = (a.locations || []).map(String);
  const locationsB = (b.locations || []).map(String);
  const limitedA = statesA.length > 0 || locationsA.length > 0;
  const limitedB = statesB.length > 0 || locationsB.length > 0;
  if (!limitedA || !limitedB) return true;
  if (!locationsA.length && !locationsB.length) return statesOverlap(statesA, statesB);
  if (!statesA.length && !statesB.length) return locationsA.some((id) => locationsB.includes(id));
  return true;
};

const isOptional = (holiday) => holiday?.type === OPTIONAL_HOLIDAY_TYPE;

// Why an existing holiday of a company on the same date stops the new one
// for that company, or "" when both can exist. Pure.
//   same name (any case): the unique index allows one per company and date
//   both active, both optional or both not, and covering any of the same
//   employees (overlapping states / locations)
// Different states on one date (regional festivals) don't clash, nor does
// an optional holiday with a regular one.
export const holidayClash = (existing, values) => {
  if (existing.name.trim().toLowerCase() === values.name.trim().toLowerCase()) {
    return `already has "${existing.name}" on this date`;
  }
  if (
    existing.isActive !== false &&
    values.isActive !== false &&
    isOptional(existing) === isOptional(values) &&
    limitsOverlap(existing, values)
  ) {
    return `already has "${existing.name}" on this date for the same employees`;
  }
  return "";
};

// Which companies get the new holiday. Pure.
//   existing: holidays of these companies on that date
// -> { create: [companyId], skipped: [{ company, reason, holiday }] }
export const planGroupCreate = (companyIds, values, existing = []) => {
  const create = [];
  const skipped = [];
  for (const company of companyIds) {
    const clash = existing
      .filter((holiday) => String(holiday.company) === String(company))
      .map((holiday) => ({ holiday, reason: holidayClash(holiday, values) }))
      .find((item) => item.reason);
    if (clash) skipped.push({ company, reason: clash.reason, holiday: clash.holiday._id });
    else create.push(company);
  }
  return { create, skipped };
};

// One list row per holiday: records sharing a groupId are shown once, with
// their companies. Pure; keeps the order of the first record of each group.
//   -> [{ ...first record, holidayIds, companies: [{ _id, name, holidayId }], groupSize }]
export const groupHolidays = (items) => {
  const groups = new Map();
  for (const item of items) {
    const key = item.groupId ? `g:${item.groupId}` : `h:${item._id}`;
    if (!groups.has(key)) groups.set(key, { ...item, holidayIds: [], companies: [] });
    const group = groups.get(key);
    group.holidayIds.push(item._id);
    const company = item.company && typeof item.company === "object" ? item.company : { _id: item.company ?? null, name: "" };
    group.companies.push({ _id: company._id ?? null, name: company.name || "", holidayId: item._id });
  }
  return [...groups.values()].map((group) => ({
    ...group,
    companies: group.companies.sort((a, b) => a.name.localeCompare(b.name)),
    groupSize: group.holidayIds.length,
  }));
};

// HR may only pick active companies. -> the companies, by id; throws 400
// naming the ones that can't be used.
const activeCompanies = async (companyIds) => {
  const found = await Company.find({ _id: { $in: companyIds } }).select("name isActive").lean();
  const byId = new Map(found.map((company) => [String(company._id), company]));
  const unavailable = companyIds.filter((id) => !byId.has(String(id)) || byId.get(String(id)).isActive === false);
  if (unavailable.length) {
    const names = unavailable.map((id) => byId.get(String(id))?.name).filter(Boolean);
    throw fieldErrors({
      companyIds: names.length
        ? `Not available (inactive): ${names.join(", ")}. Pick active companies only.`
        : "One of the selected companies was not found.",
    });
  }
  return byId;
};

// Validate a group create: the holiday fields and companyIds together.
const validateGroupInput = (body, companyError) => {
  let values = null;
  let errors = {};
  try {
    // Any valid id stands in for the company; companyIds is checked apart.
    values = validateHolidayInput({ ...body, company: "000000000000000000000000" });
  } catch (error) {
    if (!error.fields) throw error;
    errors = { ...error.fields };
  }
  if (companyError) errors.companyIds = companyError;
  if (Object.keys(errors).length) throw fieldErrors(errors);
  const { company: _ignored, ...rest } = values;
  return rest;
};

const readScope = (value) => {
  const scope = value ?? "one";
  if (!["one", "group"].includes(scope)) throw httpError(400, 'Scope must be "one" or "group".');
  return scope;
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
const POPULATE_LOCATIONS = { path: "locations", select: "name" };

const yearRange = (year) => ({ $gte: `${year}-01-01`, $lte: `${year}-12-31` });

// GET /holidays?year=2026[&company=ID][&status=active|inactive|all][&view=mine]
// Managers of holidays see every company's holidays (filterable).
// Everyone else (and managers with view=mine) sees their own company's
// active holidays that apply to their location or its state; optional
// ones are marked `chosen`, with the year's quota and how much is used.
export const listHolidays = async ({ user, employee, query = {} }) => {
  const year = /^\d{4}$/.test(String(query.year || "")) ? Number(query.year) : Number(todayStr().slice(0, 4));
  const canManage = await hasPermission(user._id, MANAGE_PERMISSION);

  // view=mine: a holiday manager's own holidays, as an employee sees them
  // (to choose optional ones).
  if (canManage && query.view !== "mine") {
    const filter = { date: yearRange(year) };
    if (query.company) {
      if (!isId(query.company)) throw httpError(400, "Invalid company.");
      filter.company = query.company;
    }
    const status = query.status || "all";
    if (status === "active") filter.isActive = true;
    else if (status === "inactive") filter.isActive = false;
    else if (status !== "all") throw httpError(400, "Status must be active, inactive or all.");

    let items = await Holiday.find(filter).populate(POPULATE_COMPANY).populate(POPULATE_LOCATIONS).sort({ date: 1, name: 1 }).lean();
    // Filtered by company: show each matching group with all its companies.
    const groupIds = filter.company ? [...new Set(items.map((item) => item.groupId).filter(Boolean).map(String))] : [];
    if (groupIds.length) {
      const { company: _company, ...rest } = filter;
      const members = await Holiday.find({ ...rest, groupId: { $in: groupIds } }).populate(POPULATE_COMPANY).populate(POPULATE_LOCATIONS).lean();
      const seen = new Set(items.map((item) => String(item._id)));
      items = [...items, ...members.filter((item) => !seen.has(String(item._id)))].sort(
        (a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name)
      );
    }
    return { year, canManage, items: groupHolidays(items) };
  }

  if (!employee?.company) return { year, canManage, items: [] };

  const scope = await employeeScope(employee);
  const [items, choices, company] = await Promise.all([
    Holiday.find({
      date: yearRange(year),
      isActive: true,
      $or: [{ company: employee.company }, { company: null }],
    })
      .populate(POPULATE_COMPANY).populate(POPULATE_LOCATIONS)
      .sort({ date: 1, name: 1 })
      .lean(),
    OptionalHolidayChoice.find({ employee: employee._id, year, status: "Chosen" }).select("holiday").lean(),
    Company.findById(employee.company).select("optionalHolidaysPerYear").lean(),
  ]);
  const chosen = new Set(choices.map((choice) => String(choice.holiday)));

  // Optional holidays are listed whether chosen or not, marked `chosen`.
  const applying = items
    .filter((holiday) => holidayApplies(holiday, { ...scope, includeOptional: true }))
    .map((holiday) => (isOptional(holiday) ? { ...holiday, chosen: chosen.has(String(holiday._id)) } : holiday));

  return {
    year,
    canManage,
    state: scope.state,
    optional: { quota: quotaOf(company), used: applying.filter((holiday) => holiday.chosen).length },
    items: applying,
  };
};

// What decides which holidays apply to an employee.
const employeeScope = async (employee) => {
  const location = employee.locationId ? await Location.findById(employee.locationId).select("address.state").lean() : null;
  return { companyId: employee.company, state: location?.address?.state || "", locationId: employee.locationId || null };
};

// POST /holidays/:id/choose: the signed-in employee chooses an optional
// holiday (optionalHolidayRules.js). In a transaction, so two requests
// can't both take the last place in the quota.
export const chooseOptionalHoliday = async (holidayId, employee, userId) => {
  if (!isId(holidayId)) throw httpError(400, "Invalid holiday.");
  if (!employee) throw httpError(403, "Employee profile not found. Please contact HR.");
  const today = todayStr();
  const [holiday, scope, company] = await Promise.all([
    Holiday.findById(holidayId).lean(),
    employeeScope(employee),
    Company.findById(employee.company).select("optionalHolidaysPerYear").lean(),
  ]);

  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      const year = holiday ? Number(holiday.date.slice(0, 4)) : null;
      // One at a time: operations of one transaction can't run in
      // parallel (MongoDB refuses to start the transaction twice).
      let [used, alreadyChosen, hasLeave, checkedIn] = [0, false, false, false];
      if (holiday) {
        used = await OptionalHolidayChoice.countDocuments({ employee: employee._id, year, status: "Chosen" }).session(session);
        alreadyChosen = await OptionalHolidayChoice.exists({ employee: employee._id, holiday: holiday._id, status: "Chosen" }).session(session);
        hasLeave = await LeaveRequest.exists({
          employee: employee._id,
          status: { $in: ["Approved", "Pending"] },
          startDate: { $lte: new Date(`${holiday.date}T23:59:59.999+05:30`) },
          endDate: { $gte: new Date(`${holiday.date}T00:00:00+05:30`) },
        }).session(session);
        checkedIn = await Attendance.exists({ employee: employee._id, date: holiday.date }).session(session);
      }

      assertCanChoose({
        holiday,
        today,
        quota: quotaOf(company),
        used,
        applies: Boolean(holiday) && holidayApplies(holiday, { ...scope, includeOptional: true }),
        alreadyChosen: Boolean(alreadyChosen),
        hasLeave: Boolean(hasLeave),
        checkedIn: Boolean(checkedIn),
      });

      const [choice] = await OptionalHolidayChoice.create(
        [{ employee: employee._id, holiday: holiday._id, date: holiday.date, year, chosenBy: userId }],
        { session }
      );
      result = choice.toObject();
    });
    return result;
  } catch (error) {
    if (error.code === 11000) throw httpError(409, "You have already chosen this holiday.");
    throw error;
  } finally {
    await session.endSession();
  }
};

// DELETE /holidays/:id/choose: withdraw the choice, before the day.
export const withdrawOptionalHoliday = async (holidayId, employee, userId) => {
  if (!isId(holidayId)) throw httpError(400, "Invalid holiday.");
  if (!employee) throw httpError(403, "Employee profile not found. Please contact HR.");
  const choice = await OptionalHolidayChoice.findOne({ employee: employee._id, holiday: holidayId, status: "Chosen" });
  assertCanWithdraw({ choice, today: todayStr() });
  Object.assign(choice, { status: "Withdrawn", withdrawnBy: userId, withdrawnAt: new Date() });
  await choice.save();
  return choice.toObject();
};

// POST /holidays
//   { companyIds: [...], ...fields } -> { status, body: { groupId, created, skipped } }
//     201 when at least one was created, 409 when every company was skipped
//   { company, ...fields } (older clients) -> { status: 201, body: holiday }
export const createHoliday = async (body, userId) => {
  const { companyIds, legacy, error } = readCompanyIds(body);

  if (legacy) {
    const values = validateHolidayInput(body);
    await assertCompany(values.company);
    await assertLocationsOf(values.company, values.locations);
    const holiday = await saveOrConflict(() => Holiday.create({ ...values, createdBy: userId, updatedBy: userId }));
    return { status: 201, body: await Holiday.findById(holiday._id).populate(POPULATE_COMPANY).populate(POPULATE_LOCATIONS).lean() };
  }

  const values = validateGroupInput(body, error);
  if (values.locations.length && companyIds.length > 1) throw fieldErrors({ locations: LOCATIONS_NEED_ONE_COMPANY });
  const companies = await activeCompanies(companyIds);
  await assertLocationsOf(companyIds[0], values.locations);

  const session = await mongoose.startSession();
  let plan;
  let createdIds = [];
  const groupId = new mongoose.Types.ObjectId();
  try {
    await session.withTransaction(async () => {
      const existing = await Holiday.find({ company: { $in: companyIds }, date: values.date })
        .select("company name type states locations isActive")
        .session(session)
        .lean();
      plan = planGroupCreate(companyIds, values, existing);
      createdIds = [];
      if (!plan.create.length) return;
      const docs = await Holiday.create(
        plan.create.map((company) => ({ ...values, company, groupId, createdBy: userId, updatedBy: userId })),
        { session, ordered: true }
      );
      createdIds = docs.map((doc) => doc._id);
    });
  } catch (caught) {
    if (caught.code === 11000) {
      throw httpError(409, "A holiday was saved for one of these companies at the same time. Nothing was created; try again.");
    }
    throw caught;
  } finally {
    await session.endSession();
  }

  const created = createdIds.length
    ? await Holiday.find({ _id: { $in: createdIds } }).populate(POPULATE_COMPANY).populate(POPULATE_LOCATIONS).sort({ name: 1 }).lean()
    : [];
  const skipped = plan.skipped.map((item) => ({
    company: { _id: item.company, name: companies.get(String(item.company))?.name || "" },
    reason: item.reason,
    holiday: item.holiday,
  }));
  const message = created.length
    ? `Added for ${created.length} compan${created.length === 1 ? "y" : "ies"}${skipped.length ? `; skipped ${skipped.length}` : ""}.`
    : "Not added: every selected company already has a clashing holiday on this date.";
  return {
    status: created.length ? 201 : 409,
    body: { message, groupId: created.length ? groupId : null, created: groupHolidays(created)[0] || null, createdCount: created.length, skipped },
  };
};

// PUT /holidays/:id[?scope=one|group]
//   one (default): this company's record. A record in a group leaves it
//     (its own details from now on); its company may change, to an active
//     company.
//   group: every record of its group gets the new details; the companies
//     stay as they are.
export const updateHoliday = async (id, body, userId, scopeValue) => {
  if (!isId(id)) throw httpError(400, "Invalid holiday.");
  const scope = readScope(scopeValue ?? body?.scope);
  const holiday = await Holiday.findById(id);
  if (!holiday) throw httpError(404, "Holiday not found.");

  if (scope === "group" && holiday.groupId) return updateGroup(holiday, body, userId);
  const { scope: _scope, companyIds: _companyIds, ...fields } = body || {};
  body = fields;

  const values = validateHolidayInput({
    name: holiday.name,
    date: holiday.date,
    type: holiday.type,
    company: holiday.company ? String(holiday.company) : undefined,
    states: holiday.states,
    locations: (holiday.locations || []).map(String),
    description: holiday.description,
    isActive: holiday.isActive,
    ...body,
  });
  // Moving it to another company: only an active one can be picked.
  if (String(values.company) !== String(holiday.company)) {
    const company = await Company.findById(values.company).select("isActive").lean();
    if (!company) throw fieldErrors({ company: "The company was not found." });
    if (company.isActive === false) throw fieldErrors({ company: "Pick an active company." });
  }
  await assertLocationsOf(values.company, values.locations);

  const inGroup = holiday.groupId ? await Holiday.countDocuments({ groupId: holiday.groupId }) : 0;
  Object.assign(holiday, values, { updatedBy: userId }, inGroup > 1 ? { groupId: null } : {});
  await saveOrConflict(() => holiday.save());
  return Holiday.findById(holiday._id).populate(POPULATE_COMPANY).populate(POPULATE_LOCATIONS).lean();
};

const updateGroup = async (holiday, body, userId) => {
  const { scope: _scope, company: _company, companyIds: _companyIds, ...fields } = body || {};
  const values = validateHolidayInput({
    name: holiday.name,
    date: holiday.date,
    type: holiday.type,
    states: holiday.states,
    locations: (holiday.locations || []).map(String),
    description: holiday.description,
    isActive: holiday.isActive,
    ...fields,
    company: String(holiday.company),
  });
  const { company: _same, ...set } = values;
  if (set.locations.length) {
    const companies = await Holiday.distinct("company", { groupId: holiday.groupId });
    if (companies.length > 1) throw fieldErrors({ locations: LOCATIONS_NEED_ONE_COMPANY });
    await assertLocationsOf(holiday.company, set.locations);
  }

  const session = await mongoose.startSession();
  let updatedCount = 0;
  try {
    await session.withTransaction(async () => {
      const result = await Holiday.updateMany({ groupId: holiday.groupId }, { $set: { ...set, updatedBy: userId } }, { session, runValidators: true });
      updatedCount = result.modifiedCount;
    });
  } catch (error) {
    if (error.code === 11000) {
      throw fieldErrors({ name: "One of the companies in this group already has a holiday with this name on this date." });
    }
    throw error;
  } finally {
    await session.endSession();
  }
  const members = await Holiday.find({ groupId: holiday.groupId }).populate(POPULATE_COMPANY).populate(POPULATE_LOCATIONS).lean();
  return { ...groupHolidays(members)[0], updatedCount };
};

// DELETE /holidays/:id[?scope=one|group]: this company's record (default)
// or its whole group.
export const deleteHoliday = async (id, scopeValue) => {
  if (!isId(id)) throw httpError(400, "Invalid holiday.");
  const scope = readScope(scopeValue);
  const holiday = await Holiday.findById(id).select("groupId").lean();
  if (!holiday) throw httpError(404, "Holiday not found.");
  if (scope === "group" && holiday.groupId) {
    const result = await Holiday.deleteMany({ groupId: holiday.groupId });
    return { deleted: true, deletedCount: result.deletedCount };
  }
  await Holiday.deleteOne({ _id: id });
  return { deleted: true, deletedCount: 1 };
};
