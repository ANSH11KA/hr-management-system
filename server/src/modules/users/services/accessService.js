// Loading users' access with codes resolved, for the role and user access
// services and scripts/grantPermission.js. The rules are in accessRules.js.

import User from "../models/User.js";
import Role from "../models/Role.js";
import Permission from "../models/Permission.js";
import { DEFAULT_ROLE_NAMES } from "../permissionDefaults.js";
import { legacyRoleDefaults, findUsersWithPermission } from "./permissionService.js";
import { effectiveCodes, LAST_HOLDER_PERMISSION } from "./accessRules.js";
import { notify } from "../../notifications/services/notify.js";

// Pluggable for tests: who holds a permission (active users, after
// denials), and the bell.
export const accessDeps = { holdersOf: (code) => findUsersWithPermission(code, { limit: 1000 }), notify };

const ids = (list = []) => list.map((item) => String(item?._id ?? item));

export const USER_ACCESS_FIELDS = "name email role roles directPermissions deniedPermissions isActive";

// The whole catalogue (about 90 documents): id -> { code, isActive }.
export const loadPermissionMaps = async (session = null) => {
  const all = await Permission.find({}).select("code isActive").session(session).lean();
  const byId = new Map(all.map((p) => [String(p._id), p]));
  const byCode = new Map(all.map((p) => [p.code, p]));
  return { byId, byCode, activeCodes: (list) => ids(list).map((id) => byId.get(id)).filter((p) => p && p.isActive !== false).map((p) => p.code) };
};

// A role with its active permission codes.
export const roleView = (role, maps) => ({
  _id: role._id,
  code: role.code,
  name: role.name,
  description: role.description || "",
  isSystem: Boolean(role.isSystem),
  isActive: role.isActive !== false,
  permissions: maps.activeCodes(role.permissions),
});

// A user's access as accessRules expects it. `roleOverrides`: Map(roleId ->
// role document) to work out the access after a role change.
export const loadAccess = async (user, { session = null, maps, roleOverrides = new Map() } = {}) => {
  const m = maps || (await loadPermissionMaps(session));
  const or = [{ _id: { $in: ids(user.roles) } }];
  if (user.role) or.push({ code: user.role });
  const docs = await Role.find({ $or: or }).session(session).lean();
  const roles = docs.map((doc) => {
    const role = roleOverrides.get(String(doc._id)) || doc;
    return { ...roleView(role, m), fixed: doc.code === user.role, assigned: ids(user.roles).includes(String(doc._id)) };
  });
  const legacy = legacyRoleDefaults(user.role, docs.map((doc) => doc.code));
  if (user.role && !docs.some((doc) => doc.code === user.role)) {
    roles.push({ _id: null, code: user.role, name: DEFAULT_ROLE_NAMES[user.role] || user.role, isSystem: true, isActive: true, permissions: [...legacy], fixed: true, missing: true, assigned: false });
  }
  return { roles, direct: m.activeCodes(user.directPermissions), denied: m.activeCodes(user.deniedPermissions) };
};

// Active users holding role.manage now (ids).
export const roleManagers = async () => (await accessDeps.holdersOf(LAST_HOLDER_PERMISSION)).map(String);

// Of `users` (documents with USER_ACCESS_FIELDS), those who hold `code` now
// and wouldn't after the change described by `after(user)` (an access).
export const losing = async (users, code, afterAccess, { session = null, maps } = {}) => {
  const m = maps || (await loadPermissionMaps(session));
  const out = [];
  for (const user of users) {
    if (user.isActive === false) continue;
    const now = effectiveCodes(await loadAccess(user, { session, maps: m }));
    if (!now.includes(code)) continue;
    const next = effectiveCodes(await afterAccess(user, m));
    if (!next.includes(code)) out.push(String(user._id));
  }
  return out;
};

// Tell every other active holder of user.access.manage about a sensitive
// change. No secrets in the message: who, what and the reason.
export const notifySensitiveChange = async ({ actorId = null, summary, reason }) => {
  const holders = (await accessDeps.holdersOf("user.access.manage")).filter((id) => String(id) !== String(actorId));
  if (!holders.length) return [];
  return accessDeps.notify(
    holders.map((id) => ({
      recipientRole: "user",
      recipient: id,
      type: "ACCESS_SENSITIVE_CHANGE",
      title: "Sensitive access change",
      message: `${summary}${reason ? ` Reason: ${reason}` : ""}`.slice(0, 1000),
      link: "/access/audit",
    }))
  ).catch(() => []);
};

export const usersOfRole = (role, session = null) =>
  User.find({ $or: [{ roles: role._id }, { role: role.code }] }).select(USER_ACCESS_FIELDS).session(session).lean();
