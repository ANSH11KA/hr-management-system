// Roles screen: list, view, create, copy, change and (de)activate custom
// roles. The three system roles (hr, manager, employee) are read-only here
// and stay managed by init:permissions; HR customises by copying one.
// Every change writes RoleAudit in the same transaction.

import mongoose from "mongoose";

import Role, { ROLE_NAME_COLLATION } from "../models/Role.js";
import RoleAudit from "../models/RoleAudit.js";
import { catalogueGroups } from "../permissionCatalogue.js";
import {
  SYSTEM_ROLE_CODES,
  added,
  assertHolds,
  assertNotLastHolder,
  checkReason,
  fail,
  removed,
  unknownCodes,
  LAST_HOLDER_PERMISSION,
} from "./accessRules.js";
import { loadAccess, loadPermissionMaps, losing, notifySensitiveChange, roleManagers, roleView, usersOfRole } from "./accessService.js";

const isId = (id) => mongoose.isValidObjectId(id);

const snapshot = (role, maps) => ({
  name: role.name,
  description: role.description || "",
  permissions: [...maps.activeCodes(role.permissions)].sort(),
  isActive: role.isActive !== false,
});

const roleOr404 = async (id, session = null) => {
  if (!isId(id)) throw fail(400, "Invalid role ID.");
  const role = await Role.findById(id).session(session).lean();
  if (!role) throw fail(404, "Role not found.");
  return role;
};

const assertCustom = (role) => {
  if (role.isSystem || SYSTEM_ROLE_CODES.includes(role.code)) {
    throw fail(403, `${role.name} is a system role, managed by init:permissions. Copy it into a custom role to change it.`);
  }
};

// The actor's own role can't be changed by them (it would change their own
// permissions).
const assertNotOwnRole = (role, actor) => {
  if ((actor.roles || []).some((r) => String(r?._id ?? r) === String(role._id)) || actor.role === role.code) {
    throw fail(403, "You hold this role, so you can't change it yourself. Ask another user with role management.");
  }
};

const cleanText = (value, label, max) => {
  const text = String(value ?? "").trim();
  if (text.length > max) throw fail(400, `${label} must not exceed ${max} characters.`, { [label.toLowerCase()]: `At most ${max} characters.` });
  return text;
};

const codeFromName = (name) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .replace(/^([^a-z])/, "r_$1")
    .slice(0, 40);

const permissionList = (value) => {
  if (!Array.isArray(value)) throw fail(400, "Permissions must be a list of permission codes.", { permissions: "A list of codes." });
  const codes = [...new Set(value.map((code) => String(code).trim()))];
  const unknown = unknownCodes(codes);
  if (unknown.length) throw fail(400, `Unknown permissions: ${unknown.join(", ")}.`, { permissions: `Unknown: ${unknown.join(", ")}` });
  return codes;
};

const inTransaction = async (work) => {
  const session = await mongoose.startSession();
  try {
    let out;
    await session.withTransaction(async () => {
      out = await work(session);
    });
    return out;
  } finally {
    await session.endSession();
  }
};

const audit = (role, action, actor, before, after, extra, session) =>
  RoleAudit.create([{ role: role._id, roleCode: role.code, action, performedBy: actor._id, before, after, ...extra }], { session });

// ----- reads -----

export const catalogue = () => ({ groups: catalogueGroups() });

export const listRoles = async () => {
  const maps = await loadPermissionMaps();
  const roles = await Role.find({}).sort({ isSystem: -1, name: 1 }).lean();
  const out = [];
  for (const role of roles) {
    const users = (await usersOfRole(role)).filter((u) => u.isActive !== false).length;
    out.push({ ...roleView(role, maps), users });
  }
  return { roles: out };
};

export const getRole = async (id) => {
  const maps = await loadPermissionMaps();
  const role = await roleOr404(id);
  const users = (await usersOfRole(role)).filter((u) => u.isActive !== false);
  return { role: { ...roleView(role, maps), users: users.length }, holders: users.slice(0, 200).map((u) => ({ _id: u._id, name: u.name, email: u.email, fixed: u.role === role.code })) };
};

// ----- changes -----

const createWith = async ({ name, code, description, permissions, reason, copiedFrom = "" }, actor) => {
  const label = cleanText(name, "Name", 80);
  if (!label) throw fail(400, "Give the role a name.", { name: "Required." });
  const roleCode = String(code ?? "").trim().toLowerCase() || codeFromName(label);
  if (!/^[a-z][a-z0-9_-]{1,39}$/.test(roleCode)) throw fail(400, "The code must start with a letter and use 2-40 of a-z, 0-9, _ or -.", { code: "Invalid code." });
  if (SYSTEM_ROLE_CODES.includes(roleCode)) throw fail(409, `"${roleCode}" is a system role code. Choose another.`, { code: "Reserved." });
  const codes = permissionList(permissions);
  assertHolds(actor.permissions, codes);
  const check = checkReason(codes, reason);
  const text = cleanText(description, "Description", 500);

  const role = await inTransaction(async (session) => {
    const clash = await Role.findOne({ $or: [{ code: roleCode }, { name: label }] }).collation(ROLE_NAME_COLLATION).session(session).lean();
    if (clash) throw fail(409, clash.code === roleCode ? `A role with the code "${roleCode}" exists.` : `A role named "${clash.name}" exists.`);
    const maps = await loadPermissionMaps(session);
    const ids = codes.map((c) => maps.byCode.get(c)?._id).filter(Boolean);
    const [doc] = await Role.create([{ name: label, code: roleCode, description: text, permissions: ids, isSystem: false, isActive: true, createdBy: actor._id, updatedBy: actor._id }], { session });
    await audit(doc, "created", actor, null, snapshot(doc, maps), { copiedFrom, reason: check.reason, sensitive: check.sensitive.length > 0 }, session);
    return doc.toObject();
  });
  if (check.sensitive.length) {
    await notifySensitiveChange({ actorId: actor._id, summary: `${actor.name || actor.email} created the role ${label} with ${check.sensitive.join(", ")}.`, reason: check.reason });
  }
  return { message: "Role created.", role: { ...roleView(role, await loadPermissionMaps()), users: 0 } };
};

// POST /roles { name, code?, description?, permissions: [codes], reason? }
export const createRole = (body, actor) => createWith(body || {}, actor);

// POST /roles/:id/copy { name, code?, description?, reason? }: same
// permissions as the source (system or custom).
export const copyRole = async (id, body, actor) => {
  const source = await roleOr404(id);
  const maps = await loadPermissionMaps();
  return createWith(
    {
      name: body?.name || `${source.name} (copy)`,
      code: body?.code,
      description: body?.description ?? source.description,
      permissions: maps.activeCodes(source.permissions),
      reason: body?.reason,
      copiedFrom: source.code,
    },
    actor
  );
};

// Shared by change and (de)activation: who would lose role.manage.
const checkLastHolder = async (role, nextRole, session) => {
  const users = await usersOfRole(role, session);
  const overrides = new Map([[String(role._id), nextRole]]);
  const lose = await losing(users, LAST_HOLDER_PERMISSION, (user, maps) => loadAccess(user, { session, maps, roleOverrides: overrides }), { session });
  if (lose.length) assertNotLastHolder(await roleManagers(), lose);
};

// PUT /roles/:id { name?, description?, permissions?, reason? }
export const updateRole = async (id, body = {}, actor) => {
  const result = await inTransaction(async (session) => {
    const role = await roleOr404(id, session);
    assertCustom(role);
    assertNotOwnRole(role, actor);
    const maps = await loadPermissionMaps(session);
    const before = snapshot(role, maps);
    const name = body.name === undefined ? role.name : cleanText(body.name, "Name", 80);
    if (!name) throw fail(400, "Give the role a name.", { name: "Required." });
    const description = body.description === undefined ? role.description || "" : cleanText(body.description, "Description", 500);
    const codes = body.permissions === undefined ? before.permissions : permissionList(body.permissions);
    const plus = added(before.permissions, codes);
    const minus = removed(before.permissions, codes);
    assertHolds(actor.permissions, plus);
    const check = checkReason([...plus, ...minus], body.reason);
    if (name !== role.name) {
      const clash = await Role.findOne({ name, _id: { $ne: role._id } }).collation(ROLE_NAME_COLLATION).session(session).lean();
      if (clash) throw fail(409, `A role named "${clash.name}" exists.`);
    }
    const ids = codes.map((c) => maps.byCode.get(c)?._id).filter(Boolean);
    if (minus.includes(LAST_HOLDER_PERMISSION)) await checkLastHolder(role, { ...role, permissions: ids }, session);
    if (!plus.length && !minus.length && name === role.name && description === (role.description || "")) return { role, unchanged: true, check };
    const updated = await Role.findOneAndUpdate({ _id: role._id }, { $set: { name, description, permissions: ids, updatedBy: actor._id } }, { returnDocument: "after", session }).lean();
    await audit(updated, "updated", actor, before, snapshot(updated, maps), { reason: check.reason, sensitive: check.sensitive.length > 0 }, session);
    return { role: updated, check, plus, minus };
  });
  if (result.check.sensitive.length && !result.unchanged) {
    const parts = [result.plus.length && `added ${result.plus.join(", ")}`, result.minus.length && `removed ${result.minus.join(", ")}`].filter(Boolean).join("; ");
    await notifySensitiveChange({ actorId: actor._id, summary: `${actor.name || actor.email} changed the role ${result.role.name}: ${parts}.`, reason: result.check.reason });
  }
  const maps = await loadPermissionMaps();
  return { message: result.unchanged ? "Nothing changed." : "Role updated.", role: roleView(result.role, maps) };
};

// GET /roles/:id/impact: active users who would lose this role's
// permissions if it were deactivated.
export const roleImpact = async (id) => {
  const role = await roleOr404(id);
  const users = (await usersOfRole(role)).filter((u) => u.isActive !== false);
  return { users: users.length };
};

// POST /roles/:id/deactivate { confirmUsers, reason? } and /activate.
// Deactivating needs confirmUsers equal to the number of active users who
// hold the role (what the screen showed), so nobody does it blind.
export const setRoleActive = async (id, active, body = {}, actor) => {
  const result = await inTransaction(async (session) => {
    const role = await roleOr404(id, session);
    assertCustom(role);
    assertNotOwnRole(role, actor);
    if ((role.isActive !== false) === active) throw fail(409, active ? "The role is already active." : "The role is already inactive.");
    const maps = await loadPermissionMaps(session);
    const codes = maps.activeCodes(role.permissions);
    if (active) assertHolds(actor.permissions, codes);
    const check = checkReason(codes, body.reason);
    const holders = (await usersOfRole(role, session)).filter((u) => u.isActive !== false);
    if (!active) {
      if (Number(body.confirmUsers) !== holders.length) {
        throw fail(409, `${holders.length} active user(s) hold this role and will lose its permissions. Confirm with that number to deactivate.`, { confirmUsers: String(holders.length) });
      }
      if (codes.includes(LAST_HOLDER_PERMISSION)) await checkLastHolder(role, { ...role, isActive: false }, session);
    }
    const before = snapshot(role, maps);
    const updated = await Role.findOneAndUpdate({ _id: role._id }, { $set: { isActive: active, updatedBy: actor._id } }, { returnDocument: "after", session }).lean();
    await audit(updated, active ? "activated" : "deactivated", actor, before, snapshot(updated, maps), { reason: check.reason, sensitive: check.sensitive.length > 0 }, session);
    return { role: updated, check, users: holders.length };
  });
  if (result.check.sensitive.length) {
    await notifySensitiveChange({
      actorId: actor._id,
      summary: `${actor.name || actor.email} ${active ? "reactivated" : "deactivated"} the role ${result.role.name} (${result.check.sensitive.join(", ")}; ${result.users} user(s)).`,
      reason: result.check.reason,
    });
  }
  return { message: active ? "Role reactivated." : "Role deactivated.", role: roleView(result.role, await loadPermissionMaps()), users: result.users };
};
