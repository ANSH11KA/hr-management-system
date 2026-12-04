
import User from "../models/User.js";
import Role from "../models/Role.js";
import Permission from "../models/Permission.js";

export const getUserPermissionCodes = async (userId) => {
  const user = await User.findById(userId)
    .select("role roles directPermissions deniedPermissions")
    .populate({
      path: "roles",
      match: { isActive: true },
      populate: {
        path: "permissions",
        match: { isActive: true },
        select: "code",
      },
    })
    .populate({
      path: "directPermissions",
      match: { isActive: true },
      select: "code",
    })
    .populate({
      path: "deniedPermissions",
      match: { isActive: true },
      select: "code",
    });

  if (!user) {
    return [];
  }

  const granted = new Set();

  // Permissions assigned through multiple roles.
  for (const role of user.roles || []) {
    for (const permission of role.permissions || []) {
      if (permission?.code) {
        granted.add(permission.code);
      }
    }
  }

  // Legacy role compatibility.
  if (user.role) {
    const legacyRole = await Role.findOne({
      code: user.role,
      isActive: true,
    }).populate({
      path: "permissions",
      match: { isActive: true },
      select: "code",
    });

    for (const permission of legacyRole?.permissions || []) {
      if (permission?.code) {
        granted.add(permission.code);
      }
    }
  }

  // Direct permissions granted to the user.
  for (const permission of user.directPermissions || []) {
    if (permission?.code) {
      granted.add(permission.code);
    }
  }

  // Explicit denials take precedence over every grant.
  for (const permission of user.deniedPermissions || []) {
    if (permission?.code) {
      granted.delete(permission.code);
    }
  }

  return [...granted];
};

export const hasPermission = async (userId, permissionCode) => {
  if (!userId || !permissionCode) {
    return false;
  }

  const permissions = await getUserPermissionCodes(userId);

  return permissions.includes(permissionCode);
};
