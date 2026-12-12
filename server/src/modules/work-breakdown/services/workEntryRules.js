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
// Status (decided 2026-12-11): a breakdown is a plan ("todo") or a record
// ("done"); the screen shows a tick box. On a task either; on a DAR line
// always done.
//   todo  any date (a warning past the task's due date); times optional
//   done  start and end required; date and end not in the future (IST)
// Ticking done is a change, so only one's own (as edit).
// Times: same day, end after start; a DAR entry on the report's date; a
// breakdown with times inside its parent's window when the parent has
// times too. Siblings may overlap (the screen warns).
// Order: by date; on a date, timed by start time, then untimed in their
// manual order (position, moved up and down).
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

export const STATUSES = Object.freeze(["todo", "done"]);

// Records made before statuses existed have none: they are done.
export const statusOf = (entry) => (entry?.status === "todo" ? "todo" : "done");
export const hasTimes = (entry) => toMinutes(entry?.startTime) !== null && toMinutes(entry?.endTime) !== null;

// Checks and tidies an entry's fields. Context:
//   today, nowMinutes - IST date and minutes since midnight
//   fixedDate         - a DAR entry's date (the report's); such entries
//                       are always done
//   parentEntry       - the entry above, if any ({ date, startTime, endTime })
//   isObjectId        - (value) => boolean, for helper and request ids
// Returns { status, text, date, startTime, endTime, minutes, helped,
// helpers, helpRequest, employeeRemark } (times and minutes null for a
// plan without times).
export const checkEntryInput = (input = {}, { today, nowMinutes, fixedDate = null, parentEntry = null, isObjectId = () => true } = {}) => {
  const rawStatus = input.status === undefined || input.status === null ? "done" : input.status;
  if (!STATUSES.includes(rawStatus)) throw fail(400, "Status must be To do or Done.");
  if (fixedDate && rawStatus !== "done") throw fail(400, "A breakdown under a daily report is always done.");
  const status = rawStatus;
  const done = status === "done";

  const text = typeof input.text === "string" ? input.text.trim() : "";
  if (!text) throw fail(400, "Say which part of the task you did.");
  if (text.length > LIMITS.text) throw fail(400, `A breakdown must be at most ${LIMITS.text} characters.`);

  const date = fixedDate || (typeof input.date === "string" ? input.date.trim() : "");
  if (!isRealDate(date)) throw fail(400, "Date must be a real date (YYYY-MM-DD).");
  if (fixedDate && input.date && input.date !== fixedDate) throw fail(400, "A breakdown under a daily report is on the report's date.");
  if (done && today && date > today) throw fail(400, "A done breakdown can't be in the future. Change the date, or keep it To do.");

  const startTime = typeof input.startTime === "string" ? input.startTime.trim() : "";
  const endTime = typeof input.endTime === "string" ? input.endTime.trim() : "";
  if (!startTime && !endTime && done) throw fail(400, "A done breakdown needs its start and end time.");
  if (Boolean(startTime) !== Boolean(endTime)) throw fail(400, "Give both the start and end time, or neither.");
  const timed = Boolean(startTime);
  let minutes = null;
  if (timed) {
    if (toMinutes(startTime) === null || toMinutes(endTime) === null) throw fail(400, "Start and end times must use HH:mm.");
    minutes = minutesBetween(startTime, endTime);
    if (minutes <= 0) throw fail(400, "End time must be after the start time (same day).");
    if (done && today && date === today && Number.isFinite(nowMinutes) && toMinutes(endTime) > nowMinutes) {
      throw fail(400, "The end time can't be in the future.");
    }
  }

  // Inside the parent's window only when both have times.
  if (parentEntry && timed && hasTimes(parentEntry)) {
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

  return { status, text, date, startTime: timed ? startTime : null, endTime: timed ? endTime : null, minutes, helped, helpers, helpRequest, employeeRemark };
};

// A plan dated after the task's due date: saved, with a warning.
// dueDate: the task's due date as YYYY-MM-DD (IST), or null.
export const dueDateWarning = (fields, dueDate) =>
  dueDate && fields.date > dueDate ? `The date is after the task's due date (${dueDate}).` : null;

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

// Changing an entry's date or times: its direct sub-entries with times
// must still fit inside, when it has times.
export const assertChildrenFit = (children, entry) => {
  if (!hasTimes(entry)) return;
  const outside = children.filter(
    (child) =>
      hasTimes(child) &&
      (child.date !== entry.date ||
        toMinutes(child.startTime) < toMinutes(entry.startTime) ||
        toMinutes(child.endTime) > toMinutes(entry.endTime))
  );
  if (outside.length) {
    throw fail(400, `${outside.length} ${outside.length === 1 ? "breakdown" : "breakdowns"} under it would fall outside the new time. Change them first.`);
  }
};

// Siblings whose time overlaps the candidate's (the screen warns; saving
// is allowed). Ignores the candidate itself when it has an _id, and
// anything without times.
export const overlapping = (siblings, candidate) =>
  !hasTimes(candidate)
    ? []
    : siblings.filter(
        (entry) =>
          !sameId(entry._id, candidate._id) &&
          hasTimes(entry) &&
          entry.date === candidate.date &&
          toMinutes(entry.startTime) < toMinutes(candidate.endTime) &&
          toMinutes(candidate.startTime) < toMinutes(entry.endTime)
      );

// =====================================================
// ORDER
// =====================================================

const created = (entry) => new Date(entry.createdAt || 0).getTime();

// Siblings' order: by date; on a date, those with times by start time,
// then those without in their manual order (position, then when added).
export const compareEntries = (a, b) => {
  if (a.date !== b.date) return a.date < b.date ? -1 : 1;
  const ta = hasTimes(a);
  const tb = hasTimes(b);
  if (ta !== tb) return ta ? -1 : 1;
  if (ta && a.startTime !== b.startTime) return a.startTime < b.startTime ? -1 : 1;
  if (!ta && (a.position || 0) !== (b.position || 0)) return (a.position || 0) - (b.position || 0);
  return created(a) - created(b);
};

// A flat list in tree order's sibling order (depth first is up to the
// screen; siblings keep this order).
export const orderEntries = (entries) => [...entries].sort((a, b) => (a.depth || 1) - (b.depth || 1) || compareEntries(a, b));

// Moving an untimed breakdown up or down among its untimed siblings on the
// same date. siblings: every live entry under the same parent (the entry
// included). Returns [{ _id, position }] for the ones whose position
// changes (the group renumbered 1..n).
export const movePlan = (siblings, entry, direction) => {
  if (!["up", "down"].includes(direction)) throw fail(400, "Move up or down.");
  if (hasTimes(entry)) throw fail(400, "A breakdown with a time is ordered by its time. Change the time to move it.");
  const group = siblings.filter((other) => !hasTimes(other) && other.date === entry.date).sort(compareEntries);
  const at = group.findIndex((other) => sameId(other._id, entry._id));
  if (at < 0) throw fail(404, "Not found");
  const to = direction === "up" ? at - 1 : at + 1;
  if (to < 0 || to >= group.length) throw fail(400, direction === "up" ? "It's already first." : "It's already last.");
  [group[at], group[to]] = [group[to], group[at]];
  return group
    .map((other, index) => ({ _id: other._id, position: index + 1, before: other.position || 0 }))
    .filter((change) => change.position !== change.before)
    .map(({ _id, position }) => ({ _id, position }));
};

// A new entry goes after its siblings in the manual order.
export const nextPosition = (siblings) => siblings.reduce((max, entry) => Math.max(max, entry.position || 0), 0) + 1;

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

// Counts and time for a parent and each entry:
//   count          direct entries
//   allCount       entries at every level below
//   doneCount      of those, done
//   doneMinutes    time of done entries
//   plannedMinutes time of to-do entries (never counted as done)
//   minutes        = doneMinutes (older screens read this)
// A breakdown inside another with times and the same status splits up that
// one's time, so its time isn't added again; otherwise it counts.
export const summarise = (entries) => {
  const byId = new Map(entries.map((entry) => [String(entry._id), entry]));
  // Counted when no ancestor (within the subtree looked at) has times and
  // the same status.
  const timed = (entry) => (entry?.minutes || 0) > 0;
  const counts = (entry, within) => {
    if (!timed(entry)) return false;
    const path = (entry.ancestors || []).map(String);
    const from = within ? path.indexOf(String(within)) + 1 : 0;
    return !path.slice(from).some((id) => {
      const above = byId.get(id);
      return above && timed(above) && statusOf(above) === statusOf(entry);
    });
  };
  const of = (list, within) => {
    const totals = { count: 0, allCount: list.length, doneCount: 0, doneMinutes: 0, plannedMinutes: 0 };
    for (const entry of list) {
      if ((entry.parentEntry ? String(entry.parentEntry) : null) === (within ? String(within) : null)) totals.count += 1;
      const done = statusOf(entry) === "done";
      if (done) totals.doneCount += 1;
      if (counts(entry, within)) totals[done ? "doneMinutes" : "plannedMinutes"] += entry.minutes || 0;
    }
    return { ...totals, minutes: totals.doneMinutes };
  };
  const byEntry = {};
  for (const entry of entries) {
    const below = entries.filter((other) => (other.ancestors || []).some((a) => sameId(a, entry._id)));
    byEntry[String(entry._id)] = of(below, entry._id);
  }
  return { root: of(entries, null), byEntry };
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
