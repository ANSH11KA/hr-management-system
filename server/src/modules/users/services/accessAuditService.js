// The Role audit page: role changes (RoleAudit) and user access changes
// (AccessAudit) together, newest first, with filters, paging and CSV.
// Read-only: both collections are append-only.

import mongoose from "mongoose";

import RoleAudit from "../models/RoleAudit.js";
import AccessAudit, { ACCESS_ACTIONS } from "../models/AccessAudit.js";
import { PERMISSION_CODES } from "../permissionDefaults.js";
import { added, fail, removed } from "./accessRules.js";

export const ROLE_ACTIONS = Object.freeze(["created", "updated", "activated", "deactivated"]);
export const MAX_CSV_ROWS = 5000;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

// Query -> { role: filter | null, access: filter | null } (null = that
// kind can't match). Pure.
export const auditFilters = (query = {}) => {
  const errors = {};
  const role = {};
  const access = {};
  let wantRole = true;
  let wantAccess = true;

  const kind = String(query.kind || "");
  if (kind === "role") wantAccess = false;
  else if (kind === "access") wantRole = false;
  else if (kind) errors.kind = "Use role or access.";

  const at = {};
  if (query.from) {
    if (!DATE.test(query.from)) errors.from = "Use YYYY-MM-DD.";
    else at.$gte = new Date(`${query.from}T00:00:00+05:30`);
  }
  if (query.to) {
    if (!DATE.test(query.to)) errors.to = "Use YYYY-MM-DD.";
    else at.$lt = new Date(new Date(`${query.to}T00:00:00+05:30`).getTime() + 24 * 3600 * 1000);
  }
  if (at.$gte && at.$lt && at.$gte >= at.$lt) errors.to = "Must be on or after the start date.";
  if (Object.keys(at).length) role.performedAt = access.performedAt = at;

  if (query.actor) {
    if (query.actor === "script") {
      wantRole = false;
      access.via = "script";
    } else if (!mongoose.isValidObjectId(query.actor)) errors.actor = "Invalid user.";
    else role.performedBy = access.performedBy = new mongoose.Types.ObjectId(String(query.actor));
  }
  if (query.user) {
    if (!mongoose.isValidObjectId(query.user)) errors.user = "Invalid user.";
    else {
      wantRole = false;
      access.user = new mongoose.Types.ObjectId(String(query.user));
    }
  }
  if (query.role) {
    const code = String(query.role).trim().toLowerCase();
    role.roleCode = code;
    access.roleCode = code;
  }
  if (query.permission) {
    const code = String(query.permission).trim();
    if (!PERMISSION_CODES.includes(code)) errors.permission = "Unknown permission.";
    role.$or = [{ "before.permissions": code }, { "after.permissions": code }];
    access.permission = code;
  }
  if (query.action) {
    const action = String(query.action);
    if (ROLE_ACTIONS.includes(action)) wantAccess = false;
    else if (ACCESS_ACTIONS.includes(action)) wantRole = false;
    else errors.action = "Unknown action.";
    role.action = access.action = action;
  }
  if (query.sensitive === "true") role.sensitive = access.sensitive = true;

  if (Object.keys(errors).length) throw fail(400, "Please correct the filters.", errors);
  return { role: wantRole ? role : null, access: wantAccess ? access : null };
};

const who = (entry) =>
  entry.via === "script"
    ? { kind: "script", label: `Script (${entry.scriptAccount || "unknown account"}, ${entry.database || "unknown database"})` }
    : { kind: "user", _id: entry.performedBy?._id || entry.performedBy || null, label: entry.performedBy?.name || entry.performedBy?.email || "Unknown user", email: entry.performedBy?.email || "" };

// One row for the page / CSV. Pure.
export const auditRow = (entry, kind) => {
  if (kind === "role") {
    const before = entry.before?.permissions || [];
    const after = entry.after?.permissions || [];
    return {
      _id: entry._id,
      kind: "role",
      at: entry.performedAt,
      action: entry.action,
      actor: who(entry),
      target: entry.roleCode,
      permission: "",
      added: entry.before ? added(before, after) : after,
      removed: entry.before ? removed(before, after) : [],
      copiedFrom: entry.copiedFrom || "",
      reason: entry.reason || "",
      sensitive: Boolean(entry.sensitive),
      before: entry.before || null,
      after: entry.after || null,
    };
  }
  const list = (s) => [...(s?.roles || []).map((r) => `role:${r}`), ...(s?.directPermissions || []), ...(s?.deniedPermissions || []).map((d) => `denied:${d}`)];
  return {
    _id: entry._id,
    kind: "access",
    at: entry.performedAt,
    action: entry.action,
    actor: who(entry),
    target: entry.userEmail || String(entry.user?._id || entry.user || ""),
    role: entry.roleCode || "",
    permission: entry.permission || "",
    added: added(list(entry.before), list(entry.after)),
    removed: removed(list(entry.before), list(entry.after)),
    copiedFrom: "",
    reason: entry.reason || "",
    sensitive: Boolean(entry.sensitive),
    before: entry.before || null,
    after: entry.after || null,
  };
};

// Newest first across both kinds. Pure.
export const mergeRows = (roleRows = [], accessRows = []) => [...roleRows, ...accessRows].sort((a, b) => new Date(b.at) - new Date(a.at) || String(b._id).localeCompare(String(a._id)));

const fetch = (Model, filter, n) =>
  filter ? Model.find(filter).sort({ performedAt: -1, _id: -1 }).limit(n).populate("performedBy", "name email").lean() : Promise.resolve([]);

const count = (Model, filter) => (filter ? Model.countDocuments(filter) : Promise.resolve(0));

// GET /access/audit?kind&from&to&actor&user&role&permission&action&sensitive&page&limit[&format=csv]
export const listAudit = async (query = {}, { csv = false } = {}) => {
  const filters = auditFilters(query);
  const size = csv ? MAX_CSV_ROWS : Math.min(Math.max(Number(query.limit) || 50, 1), 200);
  const page = csv ? 1 : Math.max(Number(query.page) || 1, 1);
  const need = page * size;
  if (need > MAX_CSV_ROWS + 200) throw fail(400, "That page is too far back. Narrow the filters (for example a date range).");
  const [roles, accesses, roleTotal, accessTotal] = [
    await fetch(RoleAudit, filters.role, need),
    await fetch(AccessAudit, filters.access, need),
    await count(RoleAudit, filters.role),
    await count(AccessAudit, filters.access),
  ];
  const rows = mergeRows(roles.map((e) => auditRow(e, "role")), accesses.map((e) => auditRow(e, "access")));
  const total = roleTotal + accessTotal;
  return { items: rows.slice((page - 1) * size, page * size), total, page, pages: Math.ceil(total / size), truncated: csv && total > MAX_CSV_ROWS };
};

export const auditCsv = (rows) => ({
  header: ["When (UTC)", "Kind", "Action", "By", "Role or user", "Role", "Permission", "Added", "Removed", "Copied from", "Sensitive", "Reason"],
  rows: rows.map((r) => [
    new Date(r.at).toISOString(),
    r.kind,
    r.action,
    r.actor.label,
    r.target,
    r.role || (r.kind === "role" ? r.target : ""),
    r.permission,
    r.added.join(" "),
    r.removed.join(" "),
    r.copiedFrom,
    r.sensitive ? "yes" : "no",
    r.reason,
  ]),
});
