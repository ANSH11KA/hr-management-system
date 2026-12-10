// Work breakdown rules. Pure: no database (docs/WORK_BREAKDOWN.md).
//
// Parents: a task assignment ("task") or a line of a daily report
// ("dar_line"). Entries nest up to MAX_DEPTH levels.
//
// Who (decided 2026-12-09):
//   add     - the owner (the task's assignee / the report's employee), and
//             on a task its helpers (work_breakdown.write)
//   change  - only one's own entries (edit and delete), while the parent
//             isn't locked
//   remark  - a reviewer in scope, never on one's own entry
//             (work_breakdown.remark); allowed even when locked
//   read    - the parent's read scope (task or DAR), plus a task's helpers
// Locked: a task while Completed; a report unless Draft or Revision
// Required (so from Submitted on).
// Times: same day, end after start, not in the future (IST), a DAR entry
// on the report's date, a sub-entry inside its parent's window. Siblings
// may overlap (the screen warns).
// Deleting an entry with sub-entries needs withChildren; then the branch
// goes.

import { inScope, sameId } from "../../employees/services/teamScope.js";

export const LIMITS = Object.freeze({
  maxDepth: 5,
  maxChildren: 50,
  maxPerParent: 500,
  text: 500,
  remark: 1000,
  helpers: 10,
});

export const WRITE = "work_breakdown.write";
export const REMARK = "work_breakdown.remark";

const DAR_EDITABLE = Object.freeze(["Draft", "Revision Required"]);

const fail = (status, message) => Object.assign(new Error(message), { status });

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/;

const isRealDate = (value) => {
  const m = DATE.exec(value);
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
};

export const toMinutes = (hhmm) => {
  const m = TIME.exec(hhmm || "");
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};

export const minutesBetween = (start, end) => {
  const a = toMinutes(start);
  const b = toMinutes(end);
  return a === null || b === null ? null : b - a;
};

const idList = (value) => (Array.isArray(value) ? value : []).map((item) => String(item?._id ?? item));

// =====================================================
// INPUT
// =====================================================

// Checks and tidies an entry's fields. Context:
//   today, nowMinutes - IST date and minutes since midnight
//   fixedDate         - a DAR entry's date (the report's)
//   parentEntry       - the entry above, if any ({ date, startTime, endTime })
//   isObjectId        - (value) => boolean, for helper and request ids
// Returns { text, date, startTime, endTime, minutes, helped, helpers,
// helpRequest, employeeRemark }.
export const checkEntryInput = (input = {}, { today, nowMinutes, fixedDate = null, parentEntry = null, isObjectId = () => true } = {}) => {
  const text = typeof input.text === "string" ? input.text.trim() : "";
  if (!text) throw fail(400, "Say what was done.");
  if (text.length > LIMITS.text) throw fail(400, `What was done must be at most ${LIMITS.text} characters.`);

  const date = fixedDate || (typeof input.date === "string" ? input.date.trim() : "");
  if (!isRealDate(date)) throw fail(400, "Date must be a real date (YYYY-MM-DD).");
  if (fixedDate && input.date && input.date !== fixedDate) throw fail(400, "A breakdown under a daily report is on the report's date.");
  if (today && date > today) throw fail(400, "The date can't be in the future.");

  const startTime = typeof input.startTime === "string" ? input.startTime.trim() : "";
  const endTime = typeof input.endTime === "string" ? input.endTime.trim() : "";
  if (toMinutes(startTime) === null || toMinutes(endTime) === null) throw fail(400, "Start and end times must use HH:mm.");
  const minutes = minutesBetween(startTime, endTime);
  if (minutes <= 0) throw fail(400, "End time must be after the start time (same day).");
  if (today && date === today && Number.isFinite(nowMinutes) && toMinutes(endTime) > nowMinutes) {
    throw fail(400, "The end time can't be in the future.");
  }

  if (parentEntry) {
    const inside =
      parentEntry.date === date &&
      toMinutes(startTime) >= toMinutes(parentEntry.startTime) &&
      toMinutes(endTime) <= toMinutes(parentEntry.endTime);
    if (!inside) throw fail(400, "A breakdown must be within the time of the breakdown above it.");
  }

  if (input.helped !== undefined && typeof input.helped !== "boolean") throw fail(400, "Helped must be yes or no.");
  const helped = input.helped === true;
  const helpers = helped ? [...new Set(idList(input.helpers))] : [];
  if (helped && helpers.length === 0) throw fail(400, "Pick who helped, or set Helped to No.");
  if (helpers.length > LIMITS.helpers) throw fail(400, `At most ${LIMITS.helpers} helpers.`);
  if (!helpers.every(isObjectId)) throw fail(400, "Invalid helper.");

  const rawRequest = input.helpRequest?._id ?? input.helpRequest ?? null;
  const helpRequest = helped && rawRequest ? String(rawRequest) : null;
  if (helpRequest && !isObjectId(helpRequest)) throw fail(400, "Invalid help request.");

  const employeeRemark = typeof input.employeeRemark === "string" ? input.employeeRemark.trim() : "";
  if (employeeRemark.length > LIMITS.remark) throw fail(400, `The remark must be at most ${LIMITS.remark} characters.`);

  return { text, date, startTime, endTime, minutes, helped, helpers, helpRequest, employeeRemark };
};

export const checkRemark = (value) => {
  if (typeof value !== "string") throw fail(400, "The remark must be text.");
  const remark = value.trim();
  if (remark.length > LIMITS.remark) throw fail(400, `The remark must be at most ${LIMITS.remark} characters.`);
  return remark;
};

// =====================================================
// NESTING AND LIMITS
// =====================================================

// { depth, ancestors } for a new entry under parentEntry (or at the top).
export const placeUnder = (parentEntry) => {
  if (!parentEntry) return { depth: 1, ancestors: [] };
  const depth = (parentEntry.depth || 1) + 1;
  if (depth > LIMITS.maxDepth) throw fail(400, `Breakdowns can go at most ${LIMITS.maxDepth} levels deep.`);
  return { depth, ancestors: [...(parentEntry.ancestors || []), parentEntry._id] };
};

// siblings: entries already directly under the same parent; total: all
// entries of the task or report line.
export const checkRoom = ({ siblings, total }) => {
  if (siblings >= LIMITS.maxChildren) throw fail(400, `At most ${LIMITS.maxChildren} breakdowns under one row.`);
  if (total >= LIMITS.maxPerParent) throw fail(400, `At most ${LIMITS.maxPerParent} breakdowns for one task or report line.`);
};

// Changing an entry's date or times: its direct sub-entries must still
// fit inside.
export const assertChildrenFit = (children, entry) => {
  const outside = children.filter(
    (child) =>
      child.date !== entry.date ||
      toMinutes(child.startTime) < toMinutes(entry.startTime) ||
      toMinutes(child.endTime) > toMinutes(entry.endTime)
  );
  if (outside.length) {
    throw fail(400, `${outside.length} ${outside.length === 1 ? "breakdown" : "breakdowns"} under it would fall outside the new time. Change them first.`);
  }
};

// Siblings whose time overlaps the candidate's (the screen warns; saving
// is allowed). Ignores the candidate itself when it has an _id.
export const overlapping = (siblings, candidate) =>
  siblings.filter(
    (entry) =>
      !sameId(entry._id, candidate._id) &&
      entry.date === candidate.date &&
      toMinutes(entry.startTime) < toMinutes(candidate.endTime) &&
      toMinutes(candidate.startTime) < toMinutes(entry.endTime)
  );

// =====================================================
// LOCKS AND ACCESS
// =====================================================

// Task: locked while Completed. Report: locked unless Draft or Revision
// Required.
export const isLocked = ({ parentType, task, report }) =>
  parentType === "task" ? task?.status === "Completed" : !DAR_EDITABLE.includes(report?.overallStatus);

const helperIdsOf = (task) => (task?.helpers || []).map((helper) => helper.employee?._id ?? helper.employee);

// The user's relation to a parent. scopeIds: the employees whose tasks or
// reports the user may read (null = everyone); reviewIds the same for
// remarks.
export const accessTo = ({ permissions = [], employee, parentType, owner, task = null, scopeIds, reviewIds }) => {
  const me = employee?._id ?? null;
  const isOwner = Boolean(me) && sameId(owner, me);
  const isHelper = parentType === "task" && Boolean(me) && helperIdsOf(task).some((id) => sameId(id, me));
  const canRead = isOwner || isHelper || inScope(scopeIds, owner);
  return {
    canRead,
    canAdd: canRead && permissions.includes(WRITE) && (isOwner || isHelper),
    canRemark: canRead && permissions.includes(REMARK) && !isOwner && inScope(reviewIds, owner),
  };
};

// Read: 404 so that others can't tell an entry exists.
export const assertCanRead = (access) => {
  if (!access.canRead) throw fail(404, "Not found");
};

export const assertCanAdd = (access, locked) => {
  assertCanRead(access);
  if (!access.canAdd) throw fail(403, "Only the person the task or report belongs to (or a helper on the task) can add breakdowns.");
  if (locked) throw fail(400, "This breakdown is read-only now: the task is completed or the report has been submitted.");
};

// Edit and delete: one's own entries, while not locked.
export const assertCanChange = (access, locked, entry, { user, employee }) => {
  assertCanAdd(access, locked);
  const own = sameId(entry.createdBy, user?._id) || (employee?._id && sameId(entry.createdByEmployee, employee._id));
  if (!own) throw fail(403, "You can change only breakdowns you added.");
};

export const assertCanRemark = (access, entry, { employee }) => {
  assertCanRead(access);
  if (employee?._id && sameId(entry.createdByEmployee, employee._id)) throw fail(403, "You can't add a manager remark to your own breakdown.");
  if (!access.canRemark) throw fail(403, "Only their manager or HR can add a manager remark.");
};

// =====================================================
// DELETE
// =====================================================

// The ids to delete: the entry, and with withChildren its whole branch.
// entries: the parent's live entries (with ancestors).
export const deletePlan = (entry, entries, { withChildren = false } = {}) => {
  const below = entries.filter((other) => (other.ancestors || []).some((id) => sameId(id, entry._id)));
  if (below.length && !withChildren) {
    throw fail(409, `This breakdown has ${below.length} ${below.length === 1 ? "breakdown" : "breakdowns"} under it. Delete them too, or delete them first.`);
  }
  return [entry._id, ...below.map((other) => other._id)];
};

// Deleting a branch removes only one's own work: a branch holding an
// entry someone else added (e.g. a helper's) can't go with it.
export const assertBranchIsOwn = (branch, { user, employee }) => {
  const others = branch.filter(
    (entry) => !sameId(entry.createdBy, user?._id) && !(employee?._id && sameId(entry.createdByEmployee, employee._id))
  );
  if (others.length) {
    throw fail(403, `${others.length} of the breakdowns under it ${others.length === 1 ? "was" : "were"} added by someone else, so this branch can't be deleted.`);
  }
};

// =====================================================
// TOTALS
// =====================================================

// Counts and time for a parent and each entry: direct entries, all
// entries below, and the time of the direct entries (sub-entries split up
// their parent's time, so they aren't added again).
export const summarise = (entries) => {
  const key = (value) => (value ? String(value) : "root");
  const byParent = new Map();
  for (const entry of entries) {
    const k = key(entry.parentEntry);
    if (!byParent.has(k)) byParent.set(k, []);
    byParent.get(k).push(entry);
  }
  const allBelow = (id) => entries.filter((entry) => (entry.ancestors || []).some((a) => sameId(a, id))).length;
  const of = (k, all) => {
    const direct = byParent.get(k) || [];
    return { count: direct.length, allCount: all, minutes: direct.reduce((sum, entry) => sum + (entry.minutes || 0), 0) };
  };
  const byEntry = {};
  for (const entry of entries) byEntry[String(entry._id)] = of(String(entry._id), allBelow(entry._id));
  return { root: of("root", entries.length), byEntry };
};

// "1h 30m", "45m", "2h"
export const formatMinutes = (minutes) => {
  const total = Math.max(0, Math.round(minutes || 0));
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (h && m) return `${h}h ${m}m`;
  if (h) return `${h}h`;
  return `${m}m`;
};
