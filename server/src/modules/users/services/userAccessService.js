// User access screen (and scripts/grantPermission.js): roles, direct grants
// and denials of one user, with where each permission comes from. Every
// change goes through applyAccessChange, which enforces the safety rules
// (accessRules.js) and writes AccessAudit in the same transaction.

import mongoose from "mongoose";

import User from "../models/User.js";
import Role from "../models/Role.js";
import AccessAudit, { ACCESS_ACTIONS } from "../models/AccessAudit.js";
import {
  accessSnapshot,
  added,
  assertHolds,
  assertNotLastHolder,
  assertNotSelf,
  checkReason,
  effectiveCodes,
  explainAccess,
  fail,
  removed,
  LAST_HOLDER_PERMISSION,
} from "./accessRules.js";
import { USER_ACCESS_FIELDS, loadAccess, loadPermissionMaps, notifySensitiveChange, roleManagers } from "./accessService.js";

const isId = (id) => mongoose.isValidObjectId(id);
const idStr = (v) => String(v?._id ?? v);

const userOr404 = async (id, session = null) => {
  if (!isId(id)) throw fail(400, "Invalid user ID.");
  const user = await User.findById(id).select(USER_ACCESS_FIELDS).session(session).lean();
  if (!user) throw fail(404, "User not found.");
  return user;
};

const view = (user, access) => ({
  user: { _id: user._id, name: user.name, email: user.email, accountType: user.role, isActive: user.isActive !== false },
  roles: access.roles.map(({ _id, code, name, isActive, isSystem, fixed, assigned, missing }) => ({ _id, code, name, isActive, isSystem, fixed: Boolean(fixed), assigned: Boolean(assigned), missing: Boolean(missing) })),
  direct: access.direct,
  denied: access.denied,
  permissions: explainAccess(access),
});

// GET /access/users?search=&page=
export const listUsers = async ({ search = "", page = 1, limit = 25 } = {}) => {
  const filter = {};
  const text = String(search || "").trim();
  if (text) {
    const rx = new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    filter.$or = [{ name: rx }, { email: rx }];
  }
  const size = Math.min(Math.max(Number(limit) || 25, 1), 100);
  const current = Math.max(Number(page) || 1, 1);
  const [items, total] = await Promise.all([
    User.find(filter).select("name email role roles directPermissions deniedPermissions isActive").populate("roles", "code name").sort({ name: 1 }).skip((current - 1) * size).limit(size).lean(),
    User.countDocuments(filter),
  ]);
  return {
    items: items.map((u) => ({
      _id: u._id,
      name: u.name,
      email: u.email,
      accountType: u.role,
      isActive: u.isActive !== false,
      roles: (u.roles || []).map((r) => r?.code).filter(Boolean),
      grants: (u.directPermissions || []).length,
      denials: (u.deniedPermissions || []).length,
    })),
    total,
    page: current,
    pages: Math.ceil(total / size),
  };
};

// GET /access/users/:id
export const getUserAccess = async (id) => {
  const user = await userOr404(id);
  return view(user, await loadAccess(user));
};

// The change on the user's fields: { roles, directPermissions, deniedPermissions } (ids).
const nextFields = (user, action, { role, permissionId }) => {
  const roles = (user.roles || []).map(idStr);
  const direct = (user.directPermissions || []).map(idStr);
  const denied = (user.deniedPermissions || []).map(idStr);
  const without = (list, id) => list.filter((x) => x !== String(id));
  switch (action) {
    case "role_assigned":
      return { roles: [...roles, String(role._id)], directPermissions: direct, deniedPermissions: denied };
    case "role_removed":
      return { roles: without(roles, role._id), directPermissions: direct, deniedPermissions: denied };
    case "permission_granted":
      // A denial still wins; it is removed separately (denial_removed).
      return { roles, directPermissions: [...direct, String(permissionId)], deniedPermissions: denied };
    case "grant_removed":
      return { roles, directPermissions: without(direct, permissionId), deniedPermissions: denied };
    case "permission_denied":
      return { roles, directPermissions: without(direct, permissionId), deniedPermissions: [...denied, String(permissionId)] };
    case "denial_removed":
      return { roles, directPermissions: direct, deniedPermissions: without(denied, permissionId) };
    default:
      throw fail(400, "Unknown change.");
  }
};

// Whether the change does anything, with a message when it doesn't.
const precheck = (user, action, { role, permissionId, code }) => {
  const has = (list, id) => (list || []).some((x) => idStr(x) === String(id));
  if (action === "role_assigned") {
    if (role.isActive === false) throw fail(409, `The role ${role.name} is inactive. Reactivate it first.`);
    if (has(user.roles, role._id) || user.role === role.code) throw fail(409, `${user.email} already has the role ${role.name}.`);
  }
  if (action === "role_removed") {
    if (user.role === role.code) throw fail(409, `${role.name} comes from ${user.email}'s account type and can't be removed here. Deny single permissions instead.`);
    if (!has(user.roles, role._id)) throw fail(409, `${user.email} doesn't have the role ${role.name}.`);
  }
  if (action === "permission_granted" && has(user.directPermissions, permissionId)) throw fail(409, `${user.email} already has ${code} granted directly.`);
  if (action === "grant_removed" && !has(user.directPermissions, permissionId)) throw fail(409, `${user.email} has no direct grant of ${code}.`);
  if (action === "permission_denied" && has(user.deniedPermissions, permissionId)) throw fail(409, `${code} is already denied to ${user.email}.`);
  if (action === "denial_removed" && !has(user.deniedPermissions, permissionId)) throw fail(409, `${code} isn't denied to ${user.email}.`);
};

const ACTION_WORDS = {
  role_assigned: "gave the role",
  role_removed: "removed the role",
  permission_granted: "granted",
  grant_removed: "removed the direct grant of",
  permission_denied: "denied",
  denial_removed: "removed the denial of",
};

// The one way access changes.
//   change: { userId | email, action, roleId | roleCode, permission, reason }
//   by: { via: "screen", user, permissions } | { via: "script", scriptAccount, database }
// Returns { message, change: "applied", access view, sensitive }.
export const applyAccessChange = async (change = {}, by) => {
  const action = String(change.action || "");
  if (!ACCESS_ACTIONS.includes(action)) throw fail(400, `Choose a change: ${ACCESS_ACTIONS.join(", ")}.`, { action: "Unknown change." });
  const isRoleAction = action.startsWith("role_");
  const actorId = by.via === "screen" ? by.user._id : null;
  let notice = null;

  const session = await mongoose.startSession();
  let result;
  try {
    await session.withTransaction(async () => {
      const user = change.email
        ? await User.findOne({ email: String(change.email).trim().toLowerCase() }).select(USER_ACCESS_FIELDS).session(session).lean()
        : await userOr404(change.userId, session);
      if (!user) throw fail(404, `No user with the email ${change.email}.`);
      if (actorId) assertNotSelf(actorId, user._id);

      const maps = await loadPermissionMaps(session);
      let role = null;
      let permissionId = null;
      let code = "";
      if (isRoleAction) {
        role = change.roleId && isId(change.roleId) ? await Role.findById(change.roleId).session(session).lean() : change.roleCode ? await Role.findOne({ code: String(change.roleCode) }).session(session).lean() : null;
        if (!role) throw fail(404, "Role not found.", { role: "Choose a role." });
      } else {
        code = String(change.permission || "").trim();
        const permission = maps.byCode.get(code);
        if (!permission) throw fail(400, `Unknown permission "${code}".`, { permission: "Choose a permission." });
        if (permission.isActive === false && ["permission_granted", "denial_removed"].includes(action)) throw fail(409, `${code} is switched off in the catalogue; granting it would do nothing.`);
        permissionId = permission._id;
      }
      precheck(user, action, { role, permissionId, code });

      const beforeAccess = await loadAccess(user, { session, maps });
      const fields = nextFields(user, action, { role, permissionId });
      const afterUser = { ...user, ...fields };
      const afterAccess = await loadAccess(afterUser, { session, maps });
      const before = effectiveCodes(beforeAccess);
      const after = effectiveCodes(afterAccess);
      const plus = added(before, after);
      const minus = removed(before, after);

      // Only what you hold: what the user gains, and for a grant or a
      // removed denial the permission itself.
      const giving = [...plus, ...(["permission_granted", "denial_removed"].includes(action) ? [code] : []), ...(action === "role_assigned" ? maps.activeCodes(role.permissions) : [])];
      assertHolds(by.via === "screen" ? by.permissions : null, giving);
      const touched = [...plus, ...minus, ...(code ? [code] : []), ...(role ? maps.activeCodes(role.permissions) : [])];
      const check = checkReason(touched, change.reason);
      if (minus.includes(LAST_HOLDER_PERMISSION) && user.isActive !== false) assertNotLastHolder(await roleManagers(), [user._id]);

      const updated = await User.findOneAndUpdate({ _id: user._id }, { $set: fields }, { returnDocument: "after", session }).select(USER_ACCESS_FIELDS).lean();
      await AccessAudit.create(
        [
          {
            user: user._id,
            userEmail: user.email,
            action,
            roleCode: role?.code || "",
            permission: code,
            sensitive: check.sensitive.length > 0,
            reason: check.reason,
            before: accessSnapshot(beforeAccess),
            after: accessSnapshot(afterAccess),
            via: by.via,
            performedBy: actorId,
            scriptAccount: by.via === "script" ? String(by.scriptAccount || "") : "",
            database: by.via === "script" ? String(by.database || "") : "",
          },
        ],
        { session }
      );
      const what = role ? role.name : code;
      if (check.sensitive.length) {
        const who = by.via === "screen" ? by.user.name || by.user.email : `A script (${by.scriptAccount || "unknown account"}, ${by.database || "unknown database"})`;
        notice = { actorId, summary: `${who} ${ACTION_WORDS[action]} ${what} ${action === "role_assigned" || action === "permission_granted" || action === "permission_denied" ? "for" : "from"} ${user.email} (${check.sensitive.join(", ")}).`, reason: check.reason };
      }
      result = { user: updated, access: afterAccess, plus, minus, sensitive: check.sensitive, message: `${user.email}: ${ACTION_WORDS[action]} ${what}.` };
    });
  } finally {
    await session.endSession();
  }
  if (notice) await notifySensitiveChange(notice);
  return { message: result.message, gained: result.plus, lost: result.minus, sensitive: result.sensitive, ...view(result.user, result.access) };
};

// Before a user is deactivated: refuse if they're the last role.manage holder.
export const assertCanDeactivateUser = async (userId) => {
  const holders = await roleManagers();
  if (holders.includes(String(userId))) assertNotLastHolder(holders, [userId]);
};
