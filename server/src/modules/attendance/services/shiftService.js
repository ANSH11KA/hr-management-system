import mongoose from "mongoose";

import Shift from "../models/Shift.js";
import Company from "../../organization/models/Company.js";
import Location from "../../organization/models/Location.js";
import Employee from "../../employees/models/Employee.js";
import User from "../../users/models/User.js";
import { DEFAULT_SHIFT, validateShiftInput } from "./shiftRules.js";

// Shift management (shift.manage). Assignments are stored on the location
// (Location.shift) and on individual employees (Employee.shift).

export const MANAGE_PERMISSION = "shift.manage";

const httpError = (statusCode, message, fields) =>
  Object.assign(new Error(message), { statusCode, ...(fields ? { fields } : {}) });

const isId = (value) => mongoose.isValidObjectId(value) && String(value).length === 24;

const conflict = (error) => {
  if (error.code !== 11000) return error;
  if (error.keyPattern?.name) {
    return httpError(400, "This company already has a shift with this name.", {
      name: "This company already has a shift with this name.",
    });
  }
  return httpError(409, "Another shift became the default at the same time. Reload and try again.");
};

// Every company starts with a default shift equal to the built-in rules,
// so nothing changes until HR edits it. Idempotent.
export const ensureDefaultShift = async (companyId, userId = null) => {
  const existing = await Shift.findOne({ company: companyId, isDefault: true }).lean();
  if (existing) return existing;
  try {
    const defaults = Object.fromEntries(Object.entries(DEFAULT_SHIFT).filter(([key]) => key !== "_id"));
    const name = (await Shift.exists({ company: companyId, name: defaults.name }))
      ? `${defaults.name} (default)`
      : defaults.name;
    return (await Shift.create({ ...defaults, name, company: companyId, createdBy: userId, updatedBy: userId })).toObject();
  } catch (error) {
    // Created by a parallel request.
    if (error.code === 11000) return Shift.findOne({ company: companyId, isDefault: true }).lean();
    throw error;
  }
};

const withCounts = async (shifts) => {
  const ids = shifts.map((shift) => shift._id);
  const [locations, employees] = await Promise.all([
    Location.aggregate([{ $match: { shift: { $in: ids } } }, { $group: { _id: "$shift", count: { $sum: 1 } } }]),
    Employee.aggregate([{ $match: { shift: { $in: ids } } }, { $group: { _id: "$shift", count: { $sum: 1 } } }]),
  ]);
  const count = (list) => new Map(list.map((item) => [String(item._id), item.count]));
  const locationCounts = count(locations);
  const employeeCounts = count(employees);
  return shifts.map((shift) => ({
    ...shift,
    locationCount: locationCounts.get(String(shift._id)) || 0,
    employeeCount: employeeCounts.get(String(shift._id)) || 0,
  }));
};

// GET /shifts?company=ID
export const listShifts = async (companyId, userId) => {
  if (!isId(companyId)) throw httpError(400, "Select a company.");
  if (!(await Company.exists({ _id: companyId }))) throw httpError(404, "Company not found.");
  await ensureDefaultShift(companyId, userId);
  const shifts = await Shift.find({ company: companyId }).sort({ isDefault: -1, name: 1 }).lean();
  return withCounts(shifts);
};

// Makes `shiftId` the company's default. Runs after the shift is saved, so
// a failed save never leaves the company without a default.
const moveDefaultTo = async (companyId, shiftId) => {
  await Shift.updateMany({ company: companyId, isDefault: true, _id: { $ne: shiftId } }, { $set: { isDefault: false } });
  await Shift.updateOne({ _id: shiftId }, { $set: { isDefault: true } });
};

export const createShift = async (body, userId) => {
  const values = validateShiftInput(body);
  if (!(await Company.exists({ _id: values.company }))) throw httpError(400, "The company was not found.", { company: "The company was not found." });
  const _id = new mongoose.Types.ObjectId();
  try {
    await Shift.create({ ...values, isDefault: false, _id, createdBy: userId, updatedBy: userId });
    if (values.isDefault) await moveDefaultTo(values.company, _id);
  } catch (error) {
    throw conflict(error);
  }
  return Shift.findById(_id).lean();
};

export const updateShift = async (id, body, userId) => {
  if (!isId(id)) throw httpError(400, "Invalid shift.");
  const shift = await Shift.findById(id);
  if (!shift) throw httpError(404, "Shift not found.");

  const values = validateShiftInput({ ...shift.toObject(), company: String(shift.company), ...body });
  if (String(values.company) !== String(shift.company)) {
    throw httpError(400, "A shift can't move to another company.", { company: "A shift can't move to another company." });
  }
  if (shift.isDefault && !values.isDefault) {
    throw httpError(400, "Make another shift the default instead.", { isDefault: "Make another shift the default instead." });
  }

  const becomesDefault = values.isDefault && !shift.isDefault;
  try {
    Object.assign(shift, values, { isDefault: shift.isDefault, updatedBy: userId });
    await shift.save();
    if (becomesDefault) await moveDefaultTo(shift.company, shift._id);
  } catch (error) {
    throw conflict(error);
  }
  return Shift.findById(shift._id).lean();
};

// Deleting unassigns it; those employees fall back to their location's
// shift or the company default.
export const deleteShift = async (id) => {
  if (!isId(id)) throw httpError(400, "Invalid shift.");
  const shift = await Shift.findById(id);
  if (!shift) throw httpError(404, "Shift not found.");
  if (shift.isDefault) throw httpError(409, "The default shift can't be deleted. Make another shift the default first.");

  await Promise.all([
    Location.updateMany({ shift: shift._id }, { $set: { shift: null } }),
    Employee.updateMany({ shift: shift._id }, { $set: { shift: null } }),
  ]);
  await shift.deleteOne();
  return { deleted: true };
};

const employeeName = (employee) =>
  [employee.personal?.firstName, employee.personal?.lastName].filter(Boolean).join(" ") || employee.user?.name || employee.employeeId;

// GET /shifts/:id/assignments
export const getAssignments = async (id) => {
  if (!isId(id)) throw httpError(400, "Invalid shift.");
  const shift = await Shift.findById(id).lean();
  if (!shift) throw httpError(404, "Shift not found.");

  const [locations, employees, companyLocations] = await Promise.all([
    Location.find({ shift: shift._id }).select("name code").sort({ name: 1 }).lean(),
    Employee.find({ shift: shift._id })
      .select("employeeId personal.firstName personal.lastName user")
      .populate("user", "name")
      .lean(),
    Location.find({ company: shift.company }).select("name code isActive shift").sort({ name: 1 }).lean(),
  ]);

  return {
    shift,
    locations,
    employees: employees
      .map((employee) => ({ _id: employee._id, employeeId: employee.employeeId, name: employeeName(employee) }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    // For the picker: every location of the company and its current shift.
    companyLocations,
  };
};

const escapeRegex = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// GET /shifts/:id/candidates?search=  Employees of the shift's company for
// the assignment picker (at most 20), with the shift each one has now.
export const searchCandidates = async (id, search = "") => {
  if (!isId(id)) throw httpError(400, "Invalid shift.");
  const shift = await Shift.findById(id).select("company").lean();
  if (!shift) throw httpError(404, "Shift not found.");

  const term = String(search || "").trim().slice(0, 80);
  const filter = { company: shift.company, employmentStatus: { $nin: ["terminated", "inactive"] } };
  if (term) {
    const regex = new RegExp(escapeRegex(term), "i");
    const users = await User.find({ $or: [{ name: regex }, { email: regex }] }).select("_id").limit(200).lean();
    filter.$or = [
      { employeeId: regex },
      { "personal.firstName": regex },
      { "personal.lastName": regex },
      { user: { $in: users.map((user) => user._id) } },
    ];
  }

  const employees = await Employee.find(filter)
    .select("employeeId personal.firstName personal.lastName user shift")
    .populate("user", "name")
    .populate("shift", "name")
    .sort({ employeeId: 1 })
    .limit(20)
    .lean();

  return employees.map((employee) => ({
    _id: employee._id,
    employeeId: employee.employeeId,
    name: employeeName(employee),
    shift: employee.shift ? { _id: employee.shift._id, name: employee.shift.name } : null,
  }));
};

// PUT /shifts/:id/assignments { locationIds?, employeeIds? }
// Each list given replaces the shift's full set of locations / employees.
// Only the company's own locations and employees can be assigned.
export const setAssignments = async (id, body = {}) => {
  if (!isId(id)) throw httpError(400, "Invalid shift.");
  const shift = await Shift.findById(id).lean();
  if (!shift) throw httpError(404, "Shift not found.");
  if (!shift.isActive) throw httpError(409, "Activate the shift before assigning it.");

  const idList = (value, label) => {
    if (value === undefined) return undefined;
    if (!Array.isArray(value) || value.some((item) => !isId(item)) || value.length > 2000) {
      throw httpError(400, `${label} must be a list of IDs.`);
    }
    return [...new Set(value.map(String))];
  };
  const locationIds = idList(body.locationIds, "Locations");
  const employeeIds = idList(body.employeeIds, "Employees");

  if (locationIds) {
    const found = await Location.countDocuments({ _id: { $in: locationIds }, company: shift.company });
    if (found !== locationIds.length) throw httpError(400, "Some locations don't belong to this shift's company.");
    await Location.updateMany({ shift: shift._id, _id: { $nin: locationIds } }, { $set: { shift: null } });
    if (locationIds.length) await Location.updateMany({ _id: { $in: locationIds } }, { $set: { shift: shift._id } });
  }

  if (employeeIds) {
    const found = await Employee.countDocuments({ _id: { $in: employeeIds }, company: shift.company });
    if (found !== employeeIds.length) throw httpError(400, "Some employees don't belong to this shift's company.");
    await Employee.updateMany({ shift: shift._id, _id: { $nin: employeeIds } }, { $set: { shift: null } });
    if (employeeIds.length) await Employee.updateMany({ _id: { $in: employeeIds } }, { $set: { shift: shift._id } });
  }

  return getAssignments(id);
};
