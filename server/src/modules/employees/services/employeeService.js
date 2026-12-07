
import mongoose from "mongoose";
import Employee from "../models/Employee.js";

export const validateManager = async (
  employeeId,
  managerId
) => {
  if (!managerId) return null;

  if (!mongoose.isValidObjectId(managerId)) {
    return "Invalid manager ID.";
  }

  if (
    employeeId &&
    String(employeeId) === String(managerId)
  ) {
    return "An employee cannot be their own manager.";
  }

  const managerEmployee = await Employee.findById(
    managerId
  ).populate("user", "role isActive");

  if (
    !managerEmployee ||
    managerEmployee.user?.role !== "manager" ||
    !managerEmployee.user?.isActive
  ) {
    return "The selected employee is not an active manager.";
  }

  let current = managerEmployee;
  const visited = new Set();

  while (current?.manager) {
    // The manager may be populated: compare its id.
    const parentId = String(current.manager._id ?? current.manager);

    if (
      employeeId &&
      parentId === String(employeeId)
    ) {
      return "This manager assignment would create a reporting cycle.";
    }

    if (visited.has(parentId)) {
      return "An existing reporting cycle was detected.";
    }

    visited.add(parentId);

    current = await Employee.findById(
      parentId
    ).select("_id manager");
  }

  return null;
};

export const belongsToManager = async (
  targetEmployee,
  managerId
) => {
  let current = targetEmployee;
  const visited = new Set();

  while (current?.manager) {
    // The manager may be populated: compare its id.
    const parentId = String(current.manager._id ?? current.manager);

    if (parentId === String(managerId)) {
      return true;
    }

    if (visited.has(parentId)) {
      return false;
    }

    visited.add(parentId);

    current = await Employee.findById(
      parentId
    ).select("_id manager");
  }

  return false;
};

export const getManagerHierarchy = async managerId => {
  const allEmployees = await Employee.find({
    manager: { $ne: null },
  }).select("_id manager");

  const allowed = new Set();
  let parents = [String(managerId)];

  while (parents.length) {
    const next = [];

    for (const employee of allEmployees) {
      const parentId = String(employee.manager);
      const employeeId = String(employee._id);

      if (
        parents.includes(parentId) &&
        !allowed.has(employeeId)
      ) {
        allowed.add(employeeId);
        next.push(employeeId);
      }
    }

    parents = next;
  }

  return [...allowed].map(
    id => new mongoose.Types.ObjectId(id)
  );
};

export const safeEmployeePopulate = async value => {
  const populateOptions = [
    {
      path: "user",
      select: "name email role mustSetPassword inviteExpiresAt",
    },
    {
      path: "manager",
      select: "employeeId user",
      populate: {
        path: "user",
        select: "name",
      },
    },
    {
      path: "functionalManager",
      select: "employeeId user",
      populate: {
        path: "user",
        select: "name",
      },
    },
    {
      path: "projectManagers",
      select: "employeeId user",
      populate: {
        path: "user",
        select: "name",
      },
    },
    {
      path: "siteManager",
      select: "employeeId user",
      populate: {
        path: "user",
        select: "name",
      },
    },
  ];

  if (value instanceof mongoose.Query) {
    return await value.populate(populateOptions);
  }

  await value.populate(populateOptions);

  return value;
};