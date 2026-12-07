// An employee's history: applied transfers and promotions, HR corrections,
// and lifecycle actions (confirm, notice, exit, ...), newest first.

import mongoose from "mongoose";

import Employee from "../models/Employee.js";
import EmployeeTransfer from "../../organization/models/EmployeeTransfer.js";
import { CORRECTION_TYPE, changedFields } from "../../organization/services/transferRules.js";

const httpError = (statusCode, message) => Object.assign(new Error(message), { statusCode });

const kindOf = (transferType) =>
  transferType === CORRECTION_TYPE ? "correction" : transferType === "Promotion" ? "promotion" : "transfer";

const userRef = (value) => (value && typeof value === "object" ? { _id: value._id, name: value.name || "" } : value || null);

// Merges applied transfers / corrections and lifecycle events into one
// list, newest first. Pure.
//   transfers: EmployeeTransfer records (status Applied), refs populated
//   lifecycle: Employee.employment.history entries
export const buildEmployeeHistory = ({ transfers = [], lifecycle = [] }) => {
  const events = [
    ...transfers.map((transfer) => ({
      id: String(transfer._id),
      kind: kindOf(transfer.transferType),
      type: transfer.transferType,
      reference: transfer.transferNumber || "",
      at: transfer.appliedAt || transfer.updatedAt || transfer.createdAt,
      effectiveDate: transfer.effectiveDate || null,
      reason: transfer.reason || "",
      by: userRef(transfer.appliedBy || transfer.requestedBy),
      changed: changedFields(transfer.from || {}, transfer.to || {}),
      from: transfer.from || {},
      to: transfer.to || {},
    })),
    ...lifecycle.map((event) => ({
      id: String(event._id),
      kind: "lifecycle",
      type: event.action,
      at: event.at,
      effectiveDate: event.effectiveDate || null,
      reason: event.reason || "",
      by: userRef(event.by),
      fromStage: event.fromStage,
      toStage: event.toStage,
    })),
  ];
  return events.sort((a, b) => new Date(b.at || 0) - new Date(a.at || 0));
};

const NAME = "name";
const EMPLOYEE_NAME = { select: "employeeId user", populate: { path: "user", select: "name" } };
const SIDE_PATHS = [
  ["company", NAME],
  ["businessUnit", NAME],
  ["department", NAME],
  ["subDepartment", NAME],
  ["designation", NAME],
  ["jobLevel", "name rank"],
  ["location", NAME],
  ["reportingManager", EMPLOYEE_NAME],
  ["functionalManager", EMPLOYEE_NAME],
  ["projectManagers", EMPLOYEE_NAME],
  ["siteManager", EMPLOYEE_NAME],
];
const POPULATE = [
  { path: "appliedBy", select: "name" },
  { path: "requestedBy", select: "name" },
  ...["from", "to"].flatMap((side) =>
    SIDE_PATHS.map(([field, how]) => (typeof how === "string" ? { path: `${side}.${field}`, select: how } : { path: `${side}.${field}`, ...how }))
  ),
];

// GET /employees/:id/history
export const getEmployeeHistory = async (id) => {
  if (!mongoose.isValidObjectId(id)) throw httpError(400, "Invalid employee ID.");
  const employee = await Employee.findById(id).select("employment.history").populate("employment.history.by", "name").lean();
  if (!employee) throw httpError(404, "Employee not found.");

  const transfers = await EmployeeTransfer.find({ employee: id, status: "Applied" }).populate(POPULATE).lean();
  return { events: buildEmployeeHistory({ transfers, lifecycle: employee.employment?.history || [] }) };
};
