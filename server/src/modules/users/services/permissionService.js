
import User from "../models/User.js";
import Role from "../models/Role.js";
import Permission from "../models/Permission.js";
import { DEFAULT_ROLE_PERMISSIONS } from "../permissionDefaults.js";

const idOf = (value) => (value?._id ?? value);

// Default permissions of a legacy role (User.role) that has no Role
// document yet, e.g. before `npm run init:permissions` has run, so the
// routes that moved from role checks to permissions keep working. Pure.
//   existingRoleCodes: codes of the Role documents found (active or not)
export const legacyRoleDefaults = (legacyRole, existingRoleCodes = []) => {
  if (!legacyRole || existingRoleCodes.includes(legacyRole)) return [];
  return DEFAULT_ROLE_PERMISSIONS[legacyRole] || [];
};

// Permission codes of a user:
//   active roles in user.roles, plus the active role whose code is the
//   legacy user.role string, give their active permissions; a legacy role
//   with no Role document at all gives its defaults (legacyRoleDefaults);
//   active directPermissions are added;
//   active deniedPermissions are removed (denials win over every grant).
//
// Two round trips at most: the user (skipped when the caller already has
// it, e.g. req.user from protect, which is reloaded on every request), then
// roles with their permissions and the direct/denied permissions together.
export const getUserPermissionCodes = async (userId, { user: loaded } = {}) => {
  const user =
    loaded ??
    (await User.findById(userId).select("role roles directPermissions deniedPermissions").lean());

  if (!user) {
    return [];
  }

  const roleIds = (user.roles || []).map(idOf).filter(Boolean);
  const directIds = (user.directPermissions || []).map(idOf).filter(Boolean);
  const deniedIds = (user.deniedPermissions || []).map(idOf).filter(Boolean);
  const roleMatch = [{ _id: { $in: roleIds } }];
  if (user.role) roleMatch.push({ code: user.role });

  const [allRoles, own] = await Promise.all([
    // Inactive roles too, to tell "no Role document for the legacy role"
    // (use the defaults) from "role switched off" (grants nothing).
    Role.aggregate([
      { $match: { $or: roleMatch } },
      { $project: { permissions: 1, code: 1, isActive: 1 } },
      {
        $lookup: {
          from: Permission.collection.name,
          localField: "permissions",
          foreignField: "_id",
          pipeline: [{ $match: { isActive: true } }, { $project: { code: 1 } }],
          as: "permissions",
        },
      },
    ]),
    directIds.length || deniedIds.length
      ? Permission.find({ _id: { $in: [...directIds, ...deniedIds] }, isActive: true }).select("code").lean()
      : [],
  ]);

  const roles = allRoles.filter((role) => role.isActive !== false);

  const granted = new Set(
    legacyRoleDefaults(user.role, allRoles.map((role) => role.code))
  );
  for (const role of roles) {
    for (const permission of role.permissions || []) {
      if (permission?.code) granted.add(permission.code);
    }
  }

  const codeById = new Map(own.map((permission) => [String(permission._id), permission.code]));
  for (const id of directIds) {
    const code = codeById.get(String(id));
    if (code) granted.add(code);
  }
  for (const id of deniedIds) {
    const code = codeById.get(String(id));
    if (code) granted.delete(code);
  }

  return [...granted];
};

// options.user: the user document when the caller already has it.
export const hasPermission = async (userId, permissionCode, options = {}) => {
  if (!userId || !permissionCode) {
    return false;
  }

  const permissions = await getUserPermissionCodes(userId, options);

  return permissions.includes(permissionCode);
};

// Active users who hold a permission, after denials: ids as strings.
// Candidates come from the roles that include it (Role documents, and
// legacy roles with no document whose defaults include it) and direct
// grants; each is then confirmed with getUserPermissionCodes.
export const findUsersWithPermission = async (permissionCode, { limit = 200 } = {}) => {
  const permission = await Permission.findOne({ code: permissionCode, isActive: true }).select("_id").lean();
  const roles = permission ? await Role.find({ permissions: permission._id }).select("_id code isActive").lean() : [];
  const legacyWithDefaults = Object.entries(DEFAULT_ROLE_PERMISSIONS)
    .filter(([code, codes]) => codes.includes(permissionCode) && !roles.some((role) => role.code === code))
    .map(([code]) => code);
  const activeRoles = roles.filter((role) => role.isActive !== false);

  const or = [];
  if (activeRoles.length) or.push({ roles: { $in: activeRoles.map((role) => role._id) } }, { role: { $in: activeRoles.map((role) => role.code) } });
  if (legacyWithDefaults.length) or.push({ role: { $in: legacyWithDefaults } });
  if (permission) or.push({ directPermissions: permission._id });
  if (!or.length) return [];

  const candidates = await User.find({ isActive: { $ne: false }, $or: or })
    .select("role roles directPermissions deniedPermissions")
    .limit(limit)
    .lean();
  const holders = [];
  for (const user of candidates) {
    if ((await getUserPermissionCodes(user._id, { user })).includes(permissionCode)) holders.push(String(user._id));
  }
  return holders;
};
