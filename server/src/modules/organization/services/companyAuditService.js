import mongoose from "mongoose";

import CompanyAuditLog from "../models/CompanyAuditLog.js";

// Company Profile audit log (spec §6): entity, field, old, new, user, time.
// Callers pass values that are already safe to store (masked where secret).

const MAX_VALUE_LENGTH = 300;

// Audit values are stored as short strings.
export const auditValue = (value) => {
  if (value === undefined || value === null || value === "") return "";
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(auditValue).join(", ").slice(0, MAX_VALUE_LENGTH);
  if (value instanceof mongoose.Types.ObjectId) return String(value);
  if (typeof value === "object") {
    if (value._id) return String(value._id);
    return JSON.stringify(value).slice(0, MAX_VALUE_LENGTH);
  }
  return String(value).slice(0, MAX_VALUE_LENGTH);
};

// Entries for every field whose value changed between before and after.
// fields: list of names, or { name: (record) => value } to derive or mask.
export const diffEntries = ({ entity, entityId = null, entityLabel = "", before, after, fields }) => {
  const getters = Array.isArray(fields)
    ? Object.fromEntries(fields.map((name) => [name, (record) => record?.[name]]))
    : fields;

  const entries = [];
  for (const [field, get] of Object.entries(getters)) {
    const oldValue = auditValue(before ? get(before) : "");
    const newValue = auditValue(after ? get(after) : "");
    if (oldValue !== newValue) {
      entries.push({ entity, entityId, entityLabel, action: "update", field, oldValue, newValue });
    }
  }
  return entries;
};

// Entries for a created, updated or deleted child record.
export const recordEntries = ({ entity, before, after, fields, label }) => {
  const record = after || before;
  const base = { entity, entityId: record?._id || null, entityLabel: label ? label(record) : "" };

  if (!before) {
    return diffEntries({ ...base, before: null, after, fields }).map((entry) => ({ ...entry, action: "create" }));
  }
  if (!after) {
    return diffEntries({ ...base, before, after: null, fields }).map((entry) => ({ ...entry, action: "delete" }));
  }
  return diffEntries({ ...base, before, after, fields });
};

export const writeAudit = async (companyId, userId, entries) => {
  const list = entries.filter(Boolean);
  if (list.length === 0) return;
  const at = new Date();
  await CompanyAuditLog.insertMany(list.map((entry) => ({ ...entry, company: companyId, user: userId, at })));
};

// Newest first. `before` is the _id of the last entry of the previous page
// (ObjectIds increase with insertion order, and one save writes several
// entries with the same `at`, so paging by time could skip some).
export const listAudit = async (companyId, { before, limit = 50 } = {}) => {
  const filter = { company: companyId };
  if (before && mongoose.Types.ObjectId.isValid(before)) filter._id = { $lt: new mongoose.Types.ObjectId(String(before)) };

  const pageSize = Math.min(Math.max(Number(limit) || 50, 1), 200);
  const entries = await CompanyAuditLog.find(filter)
    .sort({ _id: -1 })
    .limit(pageSize + 1)
    .populate("user", "name email")
    .lean();

  return {
    entries: entries.slice(0, pageSize),
    hasMore: entries.length > pageSize,
  };
};
