// Exit clearance: the database side (rules in exitClearanceRules.js).

import mongoose from "mongoose";

import Employee from "../models/Employee.js";
import ExitClearance from "../models/ExitClearance.js";
import Company from "../../organization/models/Company.js";
import CompanyDsc from "../../organization/models/CompanyDsc.js";
import { hasPermission } from "../../users/services/permissionService.js";
import { assertCanSetItem, clearanceView, newClearanceItems } from "./exitClearanceRules.js";
import { stageOf } from "./lifecycleRules.js";

export const CLEARANCE_PERMISSION = "employee.clearance.manage";

const httpError = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const isId = (value) => mongoose.isValidObjectId(value) && String(value).length === 24;
const withSession = (query, session) => (session ? query.session(session) : query);

// DSC tokens still with the employee, or being issued to them.
export const heldDscsOf = (employeeId, session = null) =>
  withSession(
    CompanyDsc.find({
      $or: [
        { "custody.holder": employeeId, "custody.status": { $in: ["with_employee", "return_pending"] } },
        { "custody.pendingTo": employeeId, "custody.status": "issue_pending" },
      ],
    })
      .select("slotNo certificateNo type custody.status company")
      .lean(),
    session
  );

const openClearance = (employeeId, session = null) => withSession(ExitClearance.findOne({ employee: employeeId, status: "Open" }), session);

// The open clearance as checked for the exit, or null.
export const clearanceForExit = async (employeeId, session = null) => {
  const clearance = await withSession(openClearance(employeeId).lean(), session);
  if (!clearance) return null;
  return clearanceView(clearance, await heldDscsOf(employeeId, session));
};

// Opens a clearance for the employee (no-op when one is open). Used by the
// lifecycle when notice starts, and by HR directly.
export const startClearance = async ({ employee, userId, session = null }) => {
  const existing = await openClearance(employee._id, session);
  if (existing) return existing;
  const company = employee.company ? await withSession(Company.findById(employee.company).select("exitClearanceItems").lean(), session) : null;
  const [clearance] = await ExitClearance.create(
    [{ employee: employee._id, company: employee.company || null, items: newClearanceItems(company), startedBy: userId }],
    { session }
  );
  return clearance;
};

// Withdrawn notice: the open clearance is cancelled.
export const cancelClearance = ({ employeeId, userId, session = null }) =>
  ExitClearance.updateOne(
    { employee: employeeId, status: "Open" },
    { $set: { status: "Cancelled", closedBy: userId, closedAt: new Date() } },
    { session }
  );

// Exit recorded: the open clearance is completed (with the override
// reason when it wasn't clear).
export const completeClearance = ({ employeeId, userId, overrideReason = "", session = null }) =>
  ExitClearance.updateOne(
    { employee: employeeId, status: "Open" },
    { $set: { status: "Completed", closedBy: userId, closedAt: new Date(), overrideReason } },
    { session }
  );

// Who may see / act: HR (permission) on anyone; a reporting manager on
// their direct report.
const accessOf = async (employee, user, actingEmployee) => {
  const canManage = await hasPermission(user._id, CLEARANCE_PERMISSION);
  const isManager = Boolean(actingEmployee && employee.manager && String(employee.manager) === String(actingEmployee._id));
  if (!canManage && !isManager) throw httpError(403, "You can't see this employee's exit clearance.");
  return { canManage, isManager };
};

const loadEmployee = async (id) => {
  if (!isId(id)) throw httpError(400, "Invalid employee ID.");
  const employee = await Employee.findById(id).select("company manager user employmentStatus employment.stage").lean();
  if (!employee) throw httpError(404, "Employee not found.");
  return employee;
};

// GET /employees/:id/clearance: the open clearance, else the latest one.
export const getEmployeeClearance = async (id, user, actingEmployee) => {
  const employee = await loadEmployee(id);
  const access = await accessOf(employee, user, actingEmployee);
  const clearance =
    (await openClearance(employee._id).lean()) || (await ExitClearance.findOne({ employee: employee._id }).sort({ createdAt: -1 }).lean());
  const view = clearance ? clearanceView(clearance, clearance.status === "Open" ? await heldDscsOf(employee._id) : []) : null;
  return {
    clearance: view,
    stage: stageOf(employee),
    canManage: access.canManage,
    canStart: access.canManage && view?.status !== "Open" && stageOf(employee) !== "exited",
  };
};

// POST /employees/:id/clearance: HR starts one (for an exit without
// notice, or notice given before clearances existed).
export const startEmployeeClearance = async (id, user, actingEmployee) => {
  const employee = await loadEmployee(id);
  const { canManage } = await accessOf(employee, user, actingEmployee);
  if (!canManage) throw httpError(403, "Only HR can start an exit clearance.");
  if (String(employee.user) === String(user._id)) throw httpError(400, "You can't start your own exit clearance.");
  if (stageOf(employee) === "exited") throw httpError(409, "This employee has already exited.");
  await startClearance({ employee, userId: user._id });
  return getEmployeeClearance(id, user, actingEmployee);
};

// PATCH /employees/:id/clearance/items/:key { status, note }
export const setClearanceItem = async (id, key, body = {}, user, actingEmployee) => {
  const employee = await loadEmployee(id);
  const access = await accessOf(employee, user, actingEmployee);
  if (String(employee.user) === String(user._id)) throw httpError(400, "You can't clear your own exit.");

  const clearance = await openClearance(employee._id);
  const { note } = assertCanSetItem({ clearance, key, status: body.status, note: body.note ?? "", ...access });
  const done = body.status !== "Pending";

  const updated = await ExitClearance.updateOne(
    { _id: clearance._id, status: "Open", "items.key": key },
    {
      $set: {
        "items.$.status": body.status,
        "items.$.note": note,
        "items.$.by": done ? user._id : null,
        "items.$.at": done ? new Date() : null,
      },
    }
  );
  if (!updated.matchedCount) throw httpError(409, "The clearance changed meanwhile. Reload and try again.");
  return getEmployeeClearance(id, user, actingEmployee);
};
