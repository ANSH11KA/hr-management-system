
import mongoose from "mongoose";
import Employee from "../models/Employee.js";
import { getUserPermissionCodes } from "../../users/services/permissionService.js";
import { managerEligibility } from "../../users/services/accessLevel.js";

const USER_ACCESS_FIELDS = "name email role roles directPermissions deniedPermissions isActive";

// Lookups tests can replace.
export const managerDeps = { permissionCodes: (user) => getUserPermissionCodes(user._id, { user }) };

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

  // Any active employee with an active login and a team-level
  // permission (accessLevel.js), not only users whose role is "manager".
  const managerEmployee = await Employee.findById(
    managerId
  ).populate("user", USER_ACCESS_FIELDS);

  const user = managerEmployee?.user || null;
  const codes = user ? await managerDeps.permissionCodes(user) : [];
  if (!managerEligibility({ employee: managerEmployee, user, codes }).ok) {
    return "The selected employee can't be a manager: they need to be active, with an active login and a team-level permission.";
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

// Employees who may be chosen as a reporting manager (validateManager's
// rule), for the pickers. Permission codes are worked out once per
// distinct access setup (role, roles, grants, denials).
export const listManagerOptions = async ({ limit = 2000 } = {}) => {
  const employees = await Employee.find({ employmentStatus: { $in: ["active", "probation"] }, user: { $ne: null } })
    .select("employeeId personal.firstName personal.middleName personal.lastName department designation employmentStatus user company")
    .populate("user", USER_ACCESS_FIELDS)
    .sort({ employeeId: 1 })
    .limit(limit)
    .lean();
  const bySetup = new Map();
  const options = [];
  for (const employee of employees) {
    const user = employee.user;
    if (!user) continue;
    const key = JSON.stringify([user.role, user.roles, user.directPermissions, user.deniedPermissions].map((v) => (Array.isArray(v) ? v.map(String).sort() : v ?? null)));
    if (!bySetup.has(key)) bySetup.set(key, managerDeps.permissionCodes(user));
    const codes = await bySetup.get(key);
    if (!managerEligibility({ employee, user, codes }).ok) continue;
    options.push({ ...employee, user: { _id: user._id, name: user.name, email: user.email, isActive: user.isActive } });
  }
  return options;
};
