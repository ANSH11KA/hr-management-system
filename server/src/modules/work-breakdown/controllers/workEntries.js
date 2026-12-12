// Work breakdown entries (docs/WORK_BREAKDOWN.md). Who may do what is in
// services/workEntryRules.js; this file loads the parent (a task, or a
// line of a daily report), works out the user's access and stores.
//
//   GET    /work-entries?task=ID | ?report=ID&line=ID   the tree, totals, access
//   GET    /work-entries/summary?tasks=ID,ID | ?report=ID  counts and time
//   POST   /work-entries                                add (body: parent + fields)
//   PATCH  /work-entries/:id                            change one's own entry
//   DELETE /work-entries/:id?withChildren=1             delete (soft)
//   PATCH  /work-entries/:id/move                       move up or down (no time)
//   PATCH  /work-entries/:id/manager-remark             manager remark

import mongoose from "mongoose";

import WorkEntry from "../models/WorkEntry.js";
import TaskAssignment from "../../tasks/models/TaskAssignment.js";
import TeamHelpRequest from "../../tasks/models/TeamHelpRequest.js";
import DailyReport from "../../daily-reports/models/DailyReport.js";
import Employee from "../../employees/models/Employee.js";
import { wrap } from "../../../shared/utils/wrap.js";
import { objectId } from "../../../shared/validation/inputs.js";
import { minutesOfDay, todayStr } from "../../../shared/utils/time.js";
import { sameId, scopedEmployeeIds } from "../../employees/services/teamScope.js";
import {
  LIMITS,
  accessTo,
  assertBranchIsOwn,
  assertCanAdd,
  assertCanChange,
  assertCanRead,
  assertCanRemark,
  assertChildrenFit,
  checkEntryInput,
  checkRemark,
  checkRoom,
  deletePlan,
  dueDateWarning,
  isLocked,
  movePlan,
  nextPosition,
  orderEntries,
  overlapping,
  placeUnder,
  statusOf,
  summarise,
} from "../services/workEntryRules.js";

const fail = (status, message) => Object.assign(new Error(message), { status });

const TASK_READ = ["task_assignment.read", "task_assignment.team.read", "task_assignment.org.read"];
const DAR_READ = ["dar.own.read", "dar.team.read", "dar.org.read"];
const TASK_SCOPE = { org: "task_assignment.org.read", team: "task_assignment.team.read" };
const DAR_SCOPE = { org: "dar.org.read", team: "dar.team.read" };

const person = {
  select: "employeeId personal.firstName personal.lastName user",
  populate: { path: "user", select: "name" },
};

const ENTRY_POPULATE = [
  { path: "createdBy", select: "name" },
  { path: "updatedBy", select: "name" },
  { path: "managerRemarkBy", select: "name" },
  { path: "doneBy", select: "name" },
  { path: "helpers", ...person },
  { path: "helpRequest", select: "status reason helper", populate: { path: "helper", ...person } },
];

// Fields the totals need.
const SUMMARY_FIELDS = "task line parentEntry ancestors status startTime endTime minutes";

// The task's due date as YYYY-MM-DD in IST, or null.
const dueDay = (task) => (task?.dueDate ? todayStr(new Date(task.dueDate)) : null);

// ---------------------------------------------------------------------
// The parent
// ---------------------------------------------------------------------

// { parentType, task } or { parentType, report, line } from a query or a body.
const parentRef = (source = {}) => {
  if (source.task) return { parentType: "task", task: objectId(source.task, { label: "Task", required: true }) };
  if (source.report) {
    return {
      parentType: "dar_line",
      report: objectId(source.report, { label: "Report", required: true }),
      line: objectId(source.line, { label: "Report line", required: true }),
    };
  }
  throw fail(400, "Say which task or report line the breakdown is for.");
};

const refOf = (entry) =>
  entry.parentType === "task"
    ? { parentType: "task", task: String(entry.task) }
    : { parentType: "dar_line", report: String(entry.report), line: String(entry.line) };

const hasAny = (req, codes) => codes.some((code) => (req.permissions || []).includes(code));

// Loads the parent and what the user may do with its breakdown. Anything
// the user can't see answers 404.
const loadParent = async (req, ref) => {
  if (ref.parentType === "task") {
    if (!hasAny(req, TASK_READ)) throw fail(404, "Not found");
    const task = await TaskAssignment.findOne({ _id: ref.task, isActive: true }).select("assignedTo helpers status title dueDate");
    if (!task) throw fail(404, "Not found");
    const { employeeIds } = await scopedEmployeeIds({ permissions: req.permissions, employee: req.employee, ...TASK_SCOPE });
    const parent = {
      parentType: "task",
      task,
      owner: task.assignedTo,
      locked: isLocked({ parentType: "task", task }),
      fixedDate: null,
      dueDate: dueDay(task),
      helpTask: task._id,
      filter: { parentType: "task", task: task._id },
    };
    return { ...parent, access: accessTo({ permissions: req.permissions, employee: req.employee, parentType: "task", owner: task.assignedTo, task, scopeIds: employeeIds, reviewIds: employeeIds }) };
  }

  if (!hasAny(req, DAR_READ)) throw fail(404, "Not found");
  const report = await DailyReport.findById(ref.report).select("employee reportDate overallStatus tasks._id tasks.taskAssignment");
  const line = (report?.tasks || []).find((item) => sameId(item._id, ref.line));
  if (!report || !line) throw fail(404, "Not found");
  const { employeeIds } = await scopedEmployeeIds({ permissions: req.permissions, employee: req.employee, ...DAR_SCOPE });
  const parent = {
    parentType: "dar_line",
    report,
    line,
    owner: report.employee,
    locked: isLocked({ parentType: "dar_line", report }),
    fixedDate: report.reportDate,
    dueDate: null,
    helpTask: line.taskAssignment || null,
    filter: { parentType: "dar_line", report: report._id, line: line._id },
  };
  return { ...parent, access: accessTo({ permissions: req.permissions, employee: req.employee, parentType: "dar_line", owner: report.employee, scopeIds: employeeIds, reviewIds: employeeIds }) };
};

// ---------------------------------------------------------------------
// Shapes
// ---------------------------------------------------------------------

const present = (entry, req) => ({
  ...entry,
  status: statusOf(entry),
  startTime: entry.startTime || null,
  endTime: entry.endTime || null,
  minutes: entry.minutes || null,
  position: entry.position || 0,
  mine: sameId(entry.createdBy?._id ?? entry.createdBy, req.user._id),
});

const loadEntries = async (filter) => orderEntries(await WorkEntry.find({ ...filter, deletedAt: null }).populate(ENTRY_POPULATE).lean());

// Warnings for a saved entry: overlapping times, a plan after the due date.
const warningsFor = (siblings, fields, parent) =>
  [...overlapWarnings(overlapping(siblings, fields)), dueDateWarning(fields, parent.dueDate)].filter(Boolean);

// Done: who ticked it and when (kept while it stays done).
const doneStamp = (fields, before, req) =>
  fields.status !== "done"
    ? { doneAt: null, doneBy: null }
    : before && statusOf(before) === "done"
      ? {}
      : { doneAt: new Date(), doneBy: req.user._id };

const presentOne = async (id, req) => {
  const entry = await WorkEntry.findById(id).populate(ENTRY_POPULATE).lean();
  return entry ? present(entry, req) : null;
};

// "Overlaps with "Call the client" (10:00-10:30)."
const overlapWarnings = (others) =>
  others.map((other) => `Overlaps with "${other.text}" (${other.startTime}-${other.endTime}).`);

// Helpers must be employees; a help request must be one of the task's
// (for a report line: the line's linked task).
const checkHelp = async (fields, parent) => {
  if (fields.helpers.length) {
    const found = await Employee.countDocuments({ _id: { $in: fields.helpers } });
    if (found !== fields.helpers.length) throw fail(400, "A helper wasn't found.");
  }
  if (fields.helpRequest) {
    const ok = parent.helpTask && (await TeamHelpRequest.exists({ _id: fields.helpRequest, task: parent.helpTask }));
    if (!ok) throw fail(400, "That help request isn't one of this task's.");
  }
};

// ---------------------------------------------------------------------
// Read
// ---------------------------------------------------------------------

// Entries of lines that were removed from a report: read-only, so nothing
// typed disappears (GET /work-entries?report=ID&removed=1).
const listRemovedLineEntries = async (req, res) => {
  const reportId = objectId(req.query.report, { label: "Report", required: true });
  if (!hasAny(req, DAR_READ)) throw fail(404, "Not found");
  const report = await DailyReport.findById(reportId).select("employee tasks._id");
  if (!report) throw fail(404, "Not found");
  const { employeeIds } = await scopedEmployeeIds({ permissions: req.permissions, employee: req.employee, ...DAR_SCOPE });
  assertCanRead(accessTo({ permissions: req.permissions, employee: req.employee, parentType: "dar_line", owner: report.employee, scopeIds: employeeIds, reviewIds: employeeIds }));
  const lineIds = (report.tasks || []).map((line) => line._id);
  const entries = await loadEntries({ parentType: "dar_line", report: report._id, line: { $nin: lineIds } });
  return res.status(200).json({
    entries: entries.map((entry) => present(entry, req)),
    summary: summarise(entries),
    access: { canAdd: false, canRemark: false, locked: true },
  });
};

export const listEntries = wrap(async (req, res) => {
  if (req.query?.report && ["1", "true"].includes(String(req.query.removed ?? ""))) return listRemovedLineEntries(req, res);
  const parent = await loadParent(req, parentRef(req.query));
  assertCanRead(parent.access);

  const entries = await loadEntries(parent.filter);

  // D2: under a report line linked to a task, that task's done entries on
  // the report's date (plans aren't work done), read-only, when the user
  // can see the task.
  let fromTask = null;
  if (parent.parentType === "dar_line" && parent.line.taskAssignment && hasAny(req, TASK_READ)) {
    try {
      const task = await loadParent(req, { parentType: "task", task: String(parent.line.taskAssignment) });
      if (task.access.canRead) {
        const taskEntries = await loadEntries({ ...task.filter, date: parent.report.reportDate, status: { $ne: "todo" } });
        fromTask = {
          task: { _id: task.task._id, title: task.task.title },
          entries: taskEntries.map((entry) => present(entry, req)),
          summary: summarise(taskEntries),
        };
      }
    } catch (error) {
      if (error.status !== 404) throw error;
    }
  }

  return res.status(200).json({
    entries: entries.map((entry) => present(entry, req)),
    summary: summarise(entries),
    access: {
      canAdd: parent.access.canAdd && !parent.locked,
      canRemark: parent.access.canRemark,
      locked: parent.locked,
    },
    fixedDate: parent.fixedDate,
    dueDate: parent.dueDate,
    // Old one-level steps already converted to entries (hidden from "Earlier steps").
    convertedSteps: entries.filter((entry) => entry.legacyStep?.step).map((entry) => String(entry.legacyStep.step)),
    fromTask,
    limits: LIMITS,
  });
});

const MAX_SUMMARY_IDS = 200;

// Counts and time per task (task cards) or per line of one report.
export const summary = wrap(async (req, res) => {
  const query = req.query || {};

  if (query.report) {
    const report = await DailyReport.findById(objectId(query.report, { label: "Report", required: true })).select("employee tasks._id");
    if (!report || !hasAny(req, DAR_READ)) throw fail(404, "Not found");
    const { employeeIds } = await scopedEmployeeIds({ permissions: req.permissions, employee: req.employee, ...DAR_SCOPE });
    assertCanRead(accessTo({ permissions: req.permissions, employee: req.employee, parentType: "dar_line", owner: report.employee, scopeIds: employeeIds, reviewIds: employeeIds }));
    const entries = await WorkEntry.find({ parentType: "dar_line", report: report._id, deletedAt: null }).select(SUMMARY_FIELDS).lean();
    const lines = {};
    for (const line of report.tasks || []) {
      lines[String(line._id)] = summarise(entries.filter((entry) => sameId(entry.line, line._id))).root;
    }
    return res.status(200).json({ lines });
  }

  const ids = String(query.tasks || "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  if (!ids.length) throw fail(400, "Say which tasks or which report.");
  if (ids.length > MAX_SUMMARY_IDS) throw fail(400, `At most ${MAX_SUMMARY_IDS} tasks at a time.`);
  if (!ids.every((value) => mongoose.Types.ObjectId.isValid(value))) throw fail(400, "Invalid task.");
  if (!hasAny(req, TASK_READ)) throw fail(404, "Not found");

  const tasks = await TaskAssignment.find({ _id: { $in: ids }, isActive: true }).select("assignedTo helpers").lean();
  const { employeeIds } = await scopedEmployeeIds({ permissions: req.permissions, employee: req.employee, ...TASK_SCOPE });
  const visible = tasks.filter(
    (task) => accessTo({ permissions: req.permissions, employee: req.employee, parentType: "task", owner: task.assignedTo, task, scopeIds: employeeIds, reviewIds: employeeIds }).canRead
  );
  const entries = visible.length
    ? await WorkEntry.find({ parentType: "task", task: { $in: visible.map((task) => task._id) }, deletedAt: null }).select(SUMMARY_FIELDS).lean()
    : [];
  const out = {};
  for (const task of visible) out[String(task._id)] = summarise(entries.filter((entry) => sameId(entry.task, task._id))).root;
  return res.status(200).json({ tasks: out });
});

// ---------------------------------------------------------------------
// Write
// ---------------------------------------------------------------------

export const createEntry = wrap(async (req, res) => {
  const body = req.body || {};
  const parent = await loadParent(req, parentRef(body));
  assertCanAdd(parent.access, parent.locked);

  const parentEntryId = objectId(body.parentEntry, { label: "Breakdown above" }) ?? null;
  let parentEntry = null;
  if (parentEntryId) {
    parentEntry = await WorkEntry.findOne({ _id: parentEntryId, ...parent.filter, deletedAt: null }).lean();
    if (!parentEntry) throw fail(404, "The breakdown above wasn't found.");
  }

  const place = placeUnder(parentEntry);
  const fields = checkEntryInput(body, {
    today: todayStr(),
    nowMinutes: minutesOfDay(),
    fixedDate: parent.fixedDate,
    parentEntry,
    isObjectId: mongoose.Types.ObjectId.isValid,
  });
  await checkHelp(fields, parent);

  const [siblings, total] = await Promise.all([
    WorkEntry.find({ ...parent.filter, parentEntry: parentEntryId, deletedAt: null }).select("text date startTime endTime position").lean(),
    WorkEntry.countDocuments({ ...parent.filter, deletedAt: null }),
  ]);
  checkRoom({ siblings: siblings.length, total });

  const now = new Date();
  const entry = await WorkEntry.create({
    ...parent.filter,
    owner: parent.owner,
    parentEntry: parentEntryId,
    ...place,
    ...fields,
    ...doneStamp(fields, null, req),
    position: nextPosition(siblings),
    createdBy: req.user._id,
    createdByEmployee: req.employee?._id ?? null,
    createdAt: now,
    updatedBy: req.user._id,
    updatedAt: now,
  });

  return res.status(201).json({
    message: "Breakdown added.",
    entry: await presentOne(entry._id, req),
    warnings: warningsFor(siblings, fields, parent),
  });
});

const loadOwnEntry = async (req) => {
  const id = objectId(req.params.id, { label: "Breakdown", required: true });
  const entry = await WorkEntry.findOne({ _id: id, deletedAt: null });
  if (!entry) throw fail(404, "Not found");
  const parent = await loadParent(req, refOf(entry));
  return { entry, parent };
};

const EDITABLE = ["status", "text", "date", "startTime", "endTime", "helped", "helpers", "helpRequest", "employeeRemark"];

// Also ticks a breakdown done or back to To do ({ status }, with the date
// and times when it has none yet).
export const updateEntry = wrap(async (req, res) => {
  const { entry, parent } = await loadOwnEntry(req);
  assertCanChange(parent.access, parent.locked, entry, req);

  const body = req.body || {};
  const input = {};
  for (const key of EDITABLE) input[key] = body[key] !== undefined ? body[key] : entry[key];
  if (body.status === undefined) input.status = statusOf(entry);
  if (body.helped === false) input.helpers = [];

  const parentEntry = entry.parentEntry ? await WorkEntry.findOne({ _id: entry.parentEntry, deletedAt: null }).lean() : null;
  const fields = checkEntryInput(input, {
    today: todayStr(),
    nowMinutes: minutesOfDay(),
    fixedDate: parent.fixedDate,
    parentEntry,
    isObjectId: mongoose.Types.ObjectId.isValid,
  });
  await checkHelp(fields, parent);

  const [children, siblings] = await Promise.all([
    WorkEntry.find({ parentEntry: entry._id, deletedAt: null }).select("date startTime endTime").lean(),
    WorkEntry.find({ ...parent.filter, parentEntry: entry.parentEntry ?? null, deletedAt: null }).select("text date startTime endTime").lean(),
  ]);
  assertChildrenFit(children, fields);

  const stamp = doneStamp(fields, entry, req);
  Object.assign(entry, fields, stamp, { updatedBy: req.user._id, updatedAt: new Date() });
  await entry.save();

  return res.status(200).json({
    message: "Breakdown saved.",
    entry: await presentOne(entry._id, req),
    warnings: warningsFor(siblings, { ...fields, _id: entry._id }, parent),
  });
});

// PATCH /work-entries/:id/move { direction: "up" | "down" }: one's own
// breakdown without a time, among its siblings without a time on that date.
export const moveEntry = wrap(async (req, res) => {
  const { entry, parent } = await loadOwnEntry(req);
  assertCanChange(parent.access, parent.locked, entry, req);
  const siblings = await WorkEntry.find({ ...parent.filter, parentEntry: entry.parentEntry ?? null, deletedAt: null })
    .select("date startTime endTime position createdAt")
    .lean();
  const changes = movePlan(siblings, entry, (req.body || {}).direction);
  if (changes.length) {
    await WorkEntry.bulkWrite(changes.map(({ _id, position }) => ({ updateOne: { filter: { _id }, update: { $set: { position } } } })));
  }
  return res.status(200).json({ message: "Moved.", moved: changes.map((change) => ({ _id: String(change._id), position: change.position })) });
});

export const deleteEntry = wrap(async (req, res) => {
  const { entry, parent } = await loadOwnEntry(req);
  assertCanChange(parent.access, parent.locked, entry, req);

  const withChildren = ["1", "true"].includes(String(req.query?.withChildren ?? req.body?.withChildren ?? ""));
  const below = await WorkEntry.find({ ...parent.filter, ancestors: entry._id, deletedAt: null }).select("_id ancestors createdBy createdByEmployee").lean();
  const ids = deletePlan(entry, below, { withChildren });
  assertBranchIsOwn(below, req);

  await WorkEntry.updateMany({ _id: { $in: ids } }, { $set: { deletedAt: new Date(), deletedBy: req.user._id } });

  return res.status(200).json({
    message: ids.length === 1 ? "Breakdown deleted." : `Breakdown and the ${ids.length - 1} ${ids.length === 2 ? "breakdown" : "breakdowns"} under it deleted.`,
    deleted: ids.map(String),
  });
});

export const saveManagerRemark = wrap(async (req, res) => {
  const { entry, parent } = await loadOwnEntry(req);
  assertCanRemark(parent.access, entry, req);

  entry.managerRemark = checkRemark((req.body || {}).managerRemark);
  entry.managerRemarkBy = req.user._id;
  entry.managerRemarkAt = new Date();
  await entry.save();

  return res.status(200).json({ message: "Remark saved.", entry: await presentOne(entry._id, req) });
});
