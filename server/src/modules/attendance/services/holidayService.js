import mongoose from "mongoose";

import Holiday, { HOLIDAY_TYPES } from "../models/Holiday.js";
import Company from "../../organization/models/Company.js";
import Location from "../../organization/models/Location.js";
import { hasPermission } from "../../users/services/permissionService.js";
import { isValidDateStr, todayStr } from "../../../shared/utils/time.js";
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

// Why an existing holiday of a company on the same date stops the new one
// for that company, or "" when both can exist. Pure.
//   same name (any case): the unique index allows one per company and date
//   both active and covering any of the same employees (overlapping states)
// Different states on one date (regional festivals) don't clash.
export const holidayClash = (existing, values) => {
  if (existing.name.trim().toLowerCase() === values.name.trim().toLowerCase()) {
    return `already has "${existing.name}" on this date`;
  }
  if (existing.isActive !== false && values.isActive !== false && statesOverlap(existing.states, values.states)) {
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

    let items = await Holiday.find(filter).populate(POPULATE_COMPANY).sort({ date: 1, name: 1 }).lean();
    // Filtered by company: show each matching group with all its companies.
    const groupIds = filter.company ? [...new Set(items.map((item) => item.groupId).filter(Boolean).map(String))] : [];
    if (groupIds.length) {
      const { company: _company, ...rest } = filter;
      const members = await Holiday.find({ ...rest, groupId: { $in: groupIds } }).populate(POPULATE_COMPANY).lean();
      const seen = new Set(items.map((item) => String(item._id)));
      items = [...items, ...members.filter((item) => !seen.has(String(item._id)))].sort(
        (a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name)
      );
    }
    return { year, canManage, items: groupHolidays(items) };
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

// POST /holidays
//   { companyIds: [...], ...fields } -> { status, body: { groupId, created, skipped } }
//     201 when at least one was created, 409 when every company was skipped
//   { company, ...fields } (older clients) -> { status: 201, body: holiday }
export const createHoliday = async (body, userId) => {
  const { companyIds, legacy, error } = readCompanyIds(body);

  if (legacy) {
    const values = validateHolidayInput(body);
    await assertCompany(values.company);
    const holiday = await saveOrConflict(() => Holiday.create({ ...values, createdBy: userId, updatedBy: userId }));
    return { status: 201, body: await Holiday.findById(holiday._id).populate(POPULATE_COMPANY).lean() };
  }

  const values = validateGroupInput(body, error);
  const companies = await activeCompanies(companyIds);

  const session = await mongoose.startSession();
  let plan;
  let createdIds = [];
  const groupId = new mongoose.Types.ObjectId();
  try {
    await session.withTransaction(async () => {
      const existing = await Holiday.find({ company: { $in: companyIds }, date: values.date })
        .select("company name states isActive")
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
    ? await Holiday.find({ _id: { $in: createdIds } }).populate(POPULATE_COMPANY).sort({ name: 1 }).lean()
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

  const inGroup = holiday.groupId ? await Holiday.countDocuments({ groupId: holiday.groupId }) : 0;
  Object.assign(holiday, values, { updatedBy: userId }, inGroup > 1 ? { groupId: null } : {});
  await saveOrConflict(() => holiday.save());
  return Holiday.findById(holiday._id).populate(POPULATE_COMPANY).lean();
};

const updateGroup = async (holiday, body, userId) => {
  const { scope: _scope, company: _company, companyIds: _companyIds, ...fields } = body || {};
  const values = validateHolidayInput({
    name: holiday.name,
    date: holiday.date,
    type: holiday.type,
    states: holiday.states,
    description: holiday.description,
    isActive: holiday.isActive,
    ...fields,
    company: String(holiday.company),
  });
  const { company: _same, ...set } = values;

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
  const members = await Holiday.find({ groupId: holiday.groupId }).populate(POPULATE_COMPANY).lean();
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
