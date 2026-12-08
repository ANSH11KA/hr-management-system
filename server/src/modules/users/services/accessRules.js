// Rules for changing access (roles, grants, denials). Pure: the services
// (roleService, accessService, scripts/grantPermission.js) load the data,
// call these, then write the change and its audit entry.
//
// An "access" is a user's access with codes resolved:
//   { roles: [{ code, name, isActive, permissions: [codes], fixed?, missing? }],
//     direct: [codes], denied: [codes] }
// fixed: the role comes from the account type (User.role) and can't be
// removed on the screens. missing: that role has no Role document yet, so
// its default permissions apply (permissionService.legacyRoleDefaults).

import { PERMISSION_CODES } from "../permissionDefaults.js";
import { isSensitive } from "../permissionCatalogue.js";

export const fail = (status, message, fields) => Object.assign(new Error(message), { statusCode: status, ...(fields ? { fields } : {}) });

const sorted = (codes) => [...new Set(codes)].sort();

// Permission codes the access gives: active roles + direct grants, minus
// denials (a denial wins). Same result as permissionService.getUserPermissionCodes.
export const effectiveCodes = ({ roles = [], direct = [], denied = [] } = {}) => {
  const granted = new Set();
  for (const role of roles) if (role.isActive !== false) for (const code of role.permissions || []) granted.add(code);
  for (const code of direct) granted.add(code);
  for (const code of denied) granted.delete(code);
  return sorted([...granted]);
};

// Every permission the user has or is denied, with where it comes from:
//   [{ code, effective, sources: ["role:hr", "direct"], denied }]
export const explainAccess = ({ roles = [], direct = [], denied = [] } = {}) => {
  const rows = new Map();
  const row = (code) => {
    if (!rows.has(code)) rows.set(code, { code, effective: false, sensitive: isSensitive(code), sources: [], denied: false });
    return rows.get(code);
  };
  for (const role of roles) if (role.isActive !== false) for (const code of role.permissions || []) row(code).sources.push(`role:${role.code}`);
  for (const code of direct) row(code).sources.push("direct");
  for (const code of denied) row(code).denied = true;
  for (const item of rows.values()) item.effective = item.sources.length > 0 && !item.denied;
  return [...rows.values()].sort((a, b) => PERMISSION_CODES.indexOf(a.code) - PERMISSION_CODES.indexOf(b.code));
};

// The audit snapshot of a user's access.
export const accessSnapshot = ({ roles = [], direct = [], denied = [] } = {}) => ({
  roles: sorted(roles.map((role) => role.code)),
  directPermissions: sorted(direct),
  deniedPermissions: sorted(denied),
});

// Codes that are in `after` but not in `before`.
export const added = (before = [], after = []) => sorted(after.filter((code) => !before.includes(code)));
export const removed = (before = [], after = []) => added(after, before);

export const unknownCodes = (codes = []) => codes.filter((code) => !PERMISSION_CODES.includes(code));

// Nobody changes their own role or permissions.
export const assertNotSelf = (actorId, targetUserId) => {
  if (actorId && String(actorId) === String(targetUserId)) throw fail(403, "You can't change your own roles or permissions. Ask another user with access management.");
};

// Nobody gives what they don't hold: `giving` are the codes a change adds
// to someone's access (or to a role). Script runs pass actorCodes = null.
export const assertHolds = (actorCodes, giving = []) => {
  if (actorCodes == null) return;
  const missing = sorted(giving.filter((code) => !actorCodes.includes(code)));
  if (missing.length) throw fail(403, `You can't give permissions you don't hold yourself: ${missing.join(", ")}.`, { permissions: missing.join(", ") });
};

// A change touching a sensitive permission (added or removed, directly or
// through a role) needs a typed reason. Returns the trimmed reason and the
// sensitive codes touched.
export const checkReason = (touched = [], reason) => {
  const sensitive = sorted(touched.filter(isSensitive));
  const text = String(reason ?? "").trim();
  if (text.length > 500) throw fail(400, "The reason must not exceed 500 characters.", { reason: "At most 500 characters." });
  if (sensitive.length && text.length < 5) {
    throw fail(400, `This changes sensitive permissions (${sensitive.join(", ")}). Give a reason.`, { reason: "Required for sensitive permissions (at least 5 characters)." });
  }
  return { reason: text, sensitive };
};

// The last active user holding role.manage can't lose it.
//   holders: ids of active users who hold it now
//   losing:  ids of users this change takes it from
export const LAST_HOLDER_PERMISSION = "role.manage";
export const assertNotLastHolder = (holders = [], losing = []) => {
  const lose = new Set(losing.map(String));
  if (!lose.size) return;
  const left = holders.map(String).filter((id) => !lose.has(id));
  if (holders.length > 0 && left.length === 0) {
    throw fail(409, "This would leave nobody able to manage roles (role.manage). Give it to another active user first.");
  }
};

// Codes of the three system roles, managed by init:permissions: a custom
// role can't take them.
export const SYSTEM_ROLE_CODES = Object.freeze(["hr", "manager", "employee"]);
