
import mongoose from "mongoose";

import DailyReport from "../../../modules/daily-reports/models/DailyReport.js";
import Employee from "../../../modules/employees/models/Employee.js";
import Task from "../../../modules/tasks/models/Task.js";
import TaskAssignment from "../../../modules/tasks/models/TaskAssignment.js";

import Company from "../../../modules/organization/models/Company.js";
import { assertInScope, assertNotOwnRecord, inScope, scopedEmployeeIds } from "../../../modules/employees/services/teamScope.js";
import {
  DAR_STATUSES,
  DEFAULT_DEADLINE_TIME,
  assertCanEdit,
  assertDayHours,
  assertReportDate,
  assertSubmittable,
  computeHours,
  reportTexts,
  submissionFields,
} from "../../../modules/daily-reports/services/darRules.js";
import { MAX_STATUS_DAYS, datesBetween, loadDayStatuses } from "../../../modules/daily-reports/services/darStatusService.js";
import { notifyDarEvent } from "../../../modules/daily-reports/services/darNotifications.js";
import { buildDarReport, darReportCsv } from "../../../modules/daily-reports/services/darReport.js";
import { sendCsv } from "../../../shared/utils/csv.js";

import { wrap } from "../../../shared/utils/wrap.js";
import { todayStr } from "../../../shared/utils/time.js";
import { addDays } from "../../../shared/utils/rules.js";
import { bool, dateStr, objectId, oneOf, text } from "../../../shared/validation/inputs.js";

// =====================================
// CONSTANTS
// =====================================

const isStr = value => typeof value === "string";

const TASK_STATUSES = [
  "Pending",
  "In Progress",
  "Completed",
  "On Hold",
];

const REVIEW_ACTIONS = [
  "Approved",
  "Rejected",
  "Revision Required",
];

const REPORT_REVIEWABLE_STATUSES = [
  "Submitted",
  "Under Review",
  "Revision Required",
];

// =====================================
// REVIEW DEADLINE
// =====================================

const getReviewDeadline = () => {
  const hours = Number(process.env.DAR_REVIEW_HOURS || 24);

  const validHours =
    Number.isFinite(hours) && hours > 0
      ? hours
      : 24;

  return new Date(
    Date.now() + validHours * 60 * 60 * 1000
  );
};

// =====================================
// DATE PARSER
// =====================================

const parseDate = value => {
  if (
    value === undefined ||
    value === null ||
    value === ""
  ) {
    return null;
  }

  const date = new Date(value);

  return Number.isNaN(date.getTime())
    ? false
    : date;
};

// =====================================
// BLOCKER PREPARATION
// =====================================

const prepareBlockers = async (
  blockers,
  oldTask = null
) => {
  if (
    blockers !== undefined &&
    !Array.isArray(blockers)
  ) {
    return {
      error: "Invalid blockers.",
    };
  }

  const oldBlockers = oldTask?.blockers || [];
  const preparedBlockers = [];

  for (const blocker of blockers || []) {
    if (
      !blocker ||
      typeof blocker !== "object" ||
      Array.isArray(blocker) ||
      !isStr(blocker.description) ||
      !blocker.description.trim()
    ) {
      return {
        error: "Blocker description is required.",
      };
    }

    const description = blocker.description.trim();

    if (description.length > 2000) {
      return {
        error: "Blocker description cannot exceed 2000 characters.",
      };
    }

    let assignedTo = null;

    if (blocker.assignedTo) {
      if (
        !mongoose.isValidObjectId(blocker.assignedTo)
      ) {
        return {
          error: "Invalid blocker assignee.",
        };
      }

      const assignedEmployee = await Employee.findById(
        blocker.assignedTo
      ).select("_id");

      if (!assignedEmployee) {
        return {
          error: "Blocker assignee not found.",
        };
      }

      assignedTo = assignedEmployee._id;
    }

    const existingBlocker = oldBlockers.find(old => {
      const sameDescription =
        old.description.trim().toLowerCase() ===
        description.toLowerCase();

      const oldAssignee = old.assignedTo
        ? old.assignedTo.toString()
        : "";

      const newAssignee = assignedTo
        ? assignedTo.toString()
        : "";

      return (
        sameDescription &&
        oldAssignee === newAssignee
      );
    });

    preparedBlockers.push({
      description,
      assignedTo,
      status: existingBlocker?.status || "Open",
      createdAt:
        existingBlocker?.createdAt || new Date(),
      resolvedAt:
        existingBlocker?.resolvedAt || null,
    });
  }

  return {
    blockers: preparedBlockers,
  };
};

// =====================================
// FIND OLD TASK ENTRY
// =====================================

const findOldTaskEntry = (
  oldTasks,
  referenceType,
  referenceId,
  taskName
) => {
  if (referenceId) {
    const match = oldTasks.find(old => {
      const oldReference =
        referenceType === "assignment"
          ? old.taskAssignment
          : old.task;

      return (
        oldReference &&
        String(oldReference) === String(referenceId)
      );
    });

    if (match) return match;
  }

  // Manual work can retain its review history when
  // the same title is submitted again.
  if (referenceType === "manual") {
    return oldTasks.find(old =>
      !old.task &&
      !old.taskAssignment &&
      old.taskNameSnapshot?.trim().toLowerCase() ===
        taskName.trim().toLowerCase()
    ) || null;
  }

  return null;
};

// =====================================
// TASK PREPARATION
//
// Supports:
// 1. TaskAssignment - actual assigned employee task.
// 2. Task - legacy predefined task.
// 3. Manual work - no database task reference.
// =====================================

const prepareTasks = async (
  tasks,
  employee,
  oldTasks = []
) => {
  if (!Array.isArray(tasks) || tasks.length === 0) {
    return {
      error: "At least one task is required.",
    };
  }

  if (!employee) {
    return {
      error: "Employee profile not found.",
    };
  }

  for (const item of tasks) {
    if (
      !item ||
      typeof item !== "object" ||
      Array.isArray(item)
    ) {
      return {
        error: "Invalid task entry.",
      };
    }
  }

  const seenReferences = new Set();
  const prepared = [];

  for (const item of tasks) {
    const assignmentId = item.taskAssignment || null;
    const legacyTaskId = item.task || null;

    if (assignmentId && legacyTaskId) {
      return {
        error: "A DAR entry cannot reference two different task types.",
      };
    }

    if (
      assignmentId &&
      !mongoose.isValidObjectId(assignmentId)
    ) {
      return {
        error: "Invalid assigned task ID.",
      };
    }

    if (
      legacyTaskId &&
      !mongoose.isValidObjectId(legacyTaskId)
    ) {
      return {
        error: "Invalid predefined task ID.",
      };
    }

    const referenceId =
      assignmentId || legacyTaskId;

    if (referenceId) {
      const referenceKey = String(referenceId);

      if (seenReferences.has(referenceKey)) {
        return {
          error: "Duplicate tasks are not allowed in one DAR.",
        };
      }

      seenReferences.add(referenceKey);
    }

    let taskAssignment = null;
    let predefinedTask = null;
    let taskNameSnapshot = "";
    let referenceType = "manual";

    // ---------------------------------
    // ACTUAL ASSIGNED TASK
    // ---------------------------------

    if (assignmentId) {
      // Their own task, or one they help on.
      taskAssignment = await TaskAssignment.findOne({
        _id: assignmentId,
        $or: [{ assignedTo: employee._id }, { "helpers.employee": employee._id }],
      });

      if (!taskAssignment) {
        return {
          error: "This assigned task does not belong to you or could not be found.",
        };
      }

      taskNameSnapshot = taskAssignment.title;
      referenceType = "assignment";
    }

    // ---------------------------------
    // LEGACY PREDEFINED TASK
    // ---------------------------------

    else if (legacyTaskId) {
      predefinedTask = await Task.findOne({
        _id: legacyTaskId,
        isActive: true,
      });

      if (!predefinedTask) {
        return {
          error: "One or more selected predefined tasks are unavailable.",
        };
      }

      if (
        predefinedTask.departments?.length &&
        !predefinedTask.departments.includes(
          employee.department
        )
      ) {
        return {
          error: `Task "${predefinedTask.title}" is not available for your department.`,
        };
      }

      if (
        predefinedTask.designations?.length &&
        !predefinedTask.designations.includes(
          employee.designation || ""
        )
      ) {
        return {
          error: `Task "${predefinedTask.title}" is not available for your designation.`,
        };
      }

      taskNameSnapshot = predefinedTask.title;
      referenceType = "legacy";
    }

    // ---------------------------------
    // MANUAL / UNASSIGNED WORK
    // ---------------------------------

    else {
      const manualTitle =
        item.taskNameSnapshot ??
        item.manualTaskTitle ??
        item.title;

      if (
        !isStr(manualTitle) ||
        !manualTitle.trim()
      ) {
        return {
          error: "Task title is required for manual work.",
        };
      }

      if (manualTitle.trim().length > 150) {
        return {
          error: "Task title cannot exceed 150 characters.",
        };
      }

      taskNameSnapshot = manualTitle.trim();
      referenceType = "manual";
    }

    // ---------------------------------
    // DESCRIPTION VALIDATION
    // ---------------------------------

    if (
      item.description !== undefined &&
      !isStr(item.description)
    ) {
      return {
        error: "Invalid task description.",
      };
    }

    if (
      isStr(item.description) &&
      item.description.length > 3000
    ) {
      return {
        error: "Task description cannot exceed 3000 characters.",
      };
    }

    // ---------------------------------
    // STATUS VALIDATION
    // ---------------------------------

    if (
      item.status !== undefined &&
      !TASK_STATUSES.includes(item.status)
    ) {
      return {
        error: "Invalid task status.",
      };
    }

    // ---------------------------------
    // HOURS VALIDATION
    // ---------------------------------

    const hoursSpent =
      item.hoursSpent === undefined ||
      item.hoursSpent === ""
        ? 0
        : Number(item.hoursSpent);

    if (
      !Number.isFinite(hoursSpent) ||
      hoursSpent < 0 ||
      hoursSpent > 24
    ) {
      return {
        error: "Hours spent must be between 0 and 24.",
      };
    }

    // ---------------------------------
    // TIME VALIDATION
    // ---------------------------------

    const startTime = parseDate(item.startTime);
    const endTime = parseDate(item.endTime);

    if (
      startTime === false ||
      endTime === false
    ) {
      return {
        error: "Invalid task start or end time.",
      };
    }

    if (
      startTime &&
      endTime &&
      endTime < startTime
    ) {
      return {
        error: "Task end time cannot be before start time.",
      };
    }

    // ---------------------------------
    // PRESERVE OLD ENTRY STATE
    // ---------------------------------

    const oldTask = findOldTaskEntry(
      oldTasks,
      referenceType,
      referenceId,
      taskNameSnapshot
    );

    const blockerResult = await prepareBlockers(
      item.blockers,
      oldTask
    );

    if (blockerResult.error) {
      return blockerResult;
    }

    const now = new Date();

    prepared.push({
      // Legacy reference stays null for new assignment/manual entries.
      task: predefinedTask?._id || null,

      // Actual employee assignment reference.
      taskAssignment: taskAssignment?._id || null,

      // Snapshot protects report history if source task changes.
      taskNameSnapshot,

      description:
        item.description?.trim() || "",

      startTime,
      endTime,
      hoursSpent,

      status:
        item.status || "In Progress",

      lastUpdatedAt: now,

      blockers: blockerResult.blockers,

      review: {
        status: "Pending",
        reviewedBy: null,
        reviewedAt: null,
        deadline: getReviewDeadline(),
        reopenedAt: null,
        reopenUntil: null,
        remarks: "",

        reviewHistory:
          oldTask?.review?.reviewHistory || [],
      },
    });
  }

  return {
    tasks: prepared,
  };
};

// =====================================
// UPDATE OVERALL DAR STATUS
// =====================================

const updateOverallStatus = report => {
  const statuses = report.tasks.map(
    task => task.review?.status || "Pending"
  );

  if (
    statuses.some(status =>
      [
        "Rejected",
        "Revision Required",
      ].includes(status)
    )
  ) {
    report.overallStatus = "Revision Required";
  } else if (
    statuses.length > 0 &&
    statuses.every(status => status === "Approved")
  ) {
    report.overallStatus = "Approved";
  } else if (
    statuses.some(status => status !== "Pending")
  ) {
    report.overallStatus = "Under Review";
  } else {
    report.overallStatus = "Submitted";
  }
};

// =====================================
// SAFE POPULATION
// =====================================

const employeePopulate = {
  path: "employee",
  select:
    "employeeId department designation personal.firstName personal.middleName personal.lastName user",
  populate: {
    path: "user",
    select: "name email",
  },
};

export const reportPopulateOptions = [
  employeePopulate,

  {
    path: "tasks.task",
  },

  {
    path: "tasks.taskAssignment",
  },

  {
    path: "tasks.blockers.assignedTo",
    select: "employeeId department designation",
  },

  {
    path: "tasks.review.reviewedBy",
    select: "employeeId",
  },

  {
    path: "tasks.review.reviewHistory.performedBy",
    select: "employeeId",
  },

  { path: "history.by", select: "name" },
  { path: "review.by", select: "name" },
];

const populateReport = async report => {
  await report.populate(reportPopulateOptions);
  return report;
};

// =====================================
// SCOPE, SETTINGS AND HISTORY
// =====================================

// own (dar.own.read), team (dar.team.read: self and reports, also past
// ones) or organisation (dar.org.read).
export const darScope = (req) =>
  scopedEmployeeIds({ permissions: req.permissions, employee: req.employee, org: "dar.org.read", team: "dar.team.read", includeInactive: true });

const deadlineTimeFor = async (employee) => {
  if (!employee?.company) return DEFAULT_DEADLINE_TIME;
  const company = await Company.findById(employee.company).select("darDeadlineTime").lean();
  return company?.darDeadlineTime || DEFAULT_DEADLINE_TIME;
};

const historyEntry = (req, action, fromStatus, toStatus, note = "") => ({
  action,
  fromStatus,
  toStatus,
  by: req.user._id,
  byEmployee: req.employee?._id || null,
  note,
  at: new Date(),
});

const badRequestOf = (message) => Object.assign(new Error(message), { statusCode: 400 });

// Prepared lines, or a 400.
const linesFrom = async (raw, employee, oldLines = []) => {
  const result = await prepareTasks(raw, employee, oldLines);
  if (result.error) throw badRequestOf(result.error);
  return result.tasks;
};

// Fills each line's hours (given, or from its start and end times) and
// returns the report total (at most 24).
const applyHours = (lines) => {
  const { lines: hours, total } = computeHours(lines);
  lines.forEach((line, index) => {
    line.hoursSpent = hours[index];
  });
  assertDayHours(total);
  return total;
};

const noLines = (raw) => raw === undefined || raw === null || (Array.isArray(raw) && raw.length === 0);

// =====================================
// CREATE: save a draft (draft: true) or submit
// POST /reports { reportDate, tasks, workDescription, completedWork,
//                 pendingWork, challenges, nextDayPlan, draft }
// =====================================

export const createReport = wrap(async (req, res) => {
  if (!req.employee) return res.status(403).json({ message: "Employee profile not found." });
  const reportDate = dateStr(req.body?.reportDate, { label: "Report date", required: true });
  assertReportDate(reportDate, todayStr());
  const draft = bool(req.body?.draft, { label: "Draft" }) === true;
  const texts = reportTexts(req.body);

  const lines = draft && noLines(req.body?.tasks) ? [] : await linesFrom(req.body?.tasks, req.employee);
  if (!draft) assertSubmittable(lines);
  const totalHours = applyHours(lines);
  const status = draft ? "Draft" : "Submitted";

  const doc = {
    employee: req.employee._id,
    reportDate,
    tasks: lines,
    ...texts,
    totalHours,
    overallStatus: status,
    history: [historyEntry(req, draft ? "draft_saved" : "submitted", null, status)],
  };
  if (!draft) Object.assign(doc, submissionFields({ report: { reportDate }, now: new Date(), deadlineTime: await deadlineTimeFor(req.employee) }));

  try {
    const report = await DailyReport.create(doc);
    if (!draft) await notifyDarEvent("submitted", report, { actorUser: req.user });
    await populateReport(report);
    return res.status(201).json({
      message: draft ? "Draft saved." : report.isLate ? "DAR submitted after the deadline (marked late)." : "DAR submitted successfully.",
      report,
    });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({ message: "You already have a DAR for this date. Open it to continue." });
    }
    throw error;
  }
});

// =====================================
// UPDATE: a draft, or a report sent back for revision (any later day).
// draft: true keeps it unsubmitted; otherwise it is (re)submitted.
// Fields not sent are kept; tasks not sent keeps the lines.
// =====================================

export const updateReport = wrap(async (req, res) => {
  if (!req.employee) return res.status(403).json({ message: "Employee profile not found." });
  objectId(req.params.id, { label: "Report", required: true });
  const report = await DailyReport.findById(req.params.id);
  if (!report) return res.status(404).json({ message: "Report not found." });
  assertCanEdit({ report, employee: req.employee });

  const draft = bool(req.body?.draft, { label: "Draft" }) === true;
  const texts = reportTexts(req.body);
  const lines =
    req.body?.tasks === undefined
      ? report.tasks
      : draft && noLines(req.body.tasks)
        ? []
        : await linesFrom(req.body.tasks, req.employee, report.tasks);
  if (!draft) assertSubmittable(lines);

  const from = report.overallStatus;
  if (req.body?.tasks !== undefined) report.tasks = lines;
  Object.assign(report, texts);
  report.totalHours = applyHours(report.tasks);

  if (draft) {
    report.history.push(historyEntry(req, "draft_saved", from, from));
  } else {
    const resubmit = from === "Revision Required";
    // Lines kept as they were go back to review too.
    if (req.body?.tasks === undefined && resubmit) {
      for (const line of report.tasks) {
        if (line.review && line.review.status !== "Approved") line.review.status = "Pending";
      }
    }
    Object.assign(report, submissionFields({ report, now: new Date(), deadlineTime: await deadlineTimeFor(req.employee) }));
    report.overallStatus = "Submitted";
    report.history.push(historyEntry(req, resubmit ? "resubmitted" : "submitted", from, "Submitted"));
  }

  await report.save();
  if (!draft) await notifyDarEvent(from === "Revision Required" ? "resubmitted" : "submitted", report, { actorUser: req.user });
  await populateReport(report);
  return res.json({
    message: draft ? "Draft saved." : from === "Revision Required" ? "DAR resubmitted." : "DAR submitted successfully.",
    report,
  });
});

// =====================================
// EMPLOYEE'S OWN DAR HISTORY (?from=&to=)
// =====================================

export const myReports = wrap(async (req, res) => {
  if (!req.employee) return res.status(403).json({ message: "Employee profile not found." });
  const from = dateStr(req.query?.from, { label: "From" });
  const to = dateStr(req.query?.to, { label: "To" });
  const filter = { employee: req.employee._id };
  if (from || to) filter.reportDate = { ...(from && { $gte: from }), ...(to && { $lte: to }) };

  const reports = await DailyReport.find(filter).populate(reportPopulateOptions.slice(1)).sort({ reportDate: -1 }).limit(500);
  return res.json(reports);
});

// =====================================
// MY DAR STATUS per day (?from=&to=, at most MAX_STATUS_DAYS; default the
// last 7 days): expected or not, submitted, late, missing.
// =====================================

export const myDarStatus = wrap(async (req, res) => {
  if (!req.employee) return res.status(403).json({ message: "Employee profile not found." });
  const today = todayStr();
  const to = dateStr(req.query?.to, { label: "To" }) || today;
  const from = dateStr(req.query?.from, { label: "From" }) || addDays(to, -6);
  if (from > to) throw badRequestOf("Start date cannot be after end date.");
  if (datesBetween(from, to).length > MAX_STATUS_DAYS) throw badRequestOf(`At most ${MAX_STATUS_DAYS} days at a time.`);

  const days = (await loadDayStatuses([req.employee], { from, to })).get(String(req.employee._id)) || [];
  const expected = days.filter((day) => day.expected && day.date < today);
  return res.json({
    from,
    to,
    days,
    summary: {
      expected: expected.length,
      submitted: expected.filter((day) => day.report && day.report.overallStatus !== "Draft").length,
      late: days.filter((day) => day.report?.isLate).length,
      missing: days.filter((day) => day.status === "missing").length,
      hours: Math.round(days.reduce((sum, day) => sum + (day.report?.totalHours || 0), 0) * 100) / 100,
    },
  });
});

// =====================================
// LIST DAR REPORTS in scope
// ?employee= &department= &from= &to= &status= &late=true
// Others' drafts are never listed.
// =====================================

export const listReports = wrap(async (req, res) => {
  const employee = objectId(req.query?.employee, { label: "Employee" });
  const department = text(req.query?.department, { label: "Department", max: 100 });
  const from = dateStr(req.query?.from, { label: "From" });
  const to = dateStr(req.query?.to, { label: "To" });
  const status = oneOf(req.query?.status, DAR_STATUSES, { label: "Status" });
  if (from && to && from > to) throw badRequestOf("Start date cannot be after end date.");

  const { employeeIds } = await darScope(req);
  if (employee) assertInScope(employeeIds, employee, "You cannot access reports outside your reporting hierarchy.");

  const filter = {};
  if (from || to) filter.reportDate = { ...(from && { $gte: from }), ...(to && { $lte: to }) };
  if (status) filter.overallStatus = status;
  if (req.query?.late === "true") filter.isLate = true;

  let ids = employee ? [new mongoose.Types.ObjectId(employee)] : employeeIds;
  if (department) {
    const inDepartment = await Employee.find({ department }).distinct("_id");
    ids = ids === null ? inDepartment : ids.filter((id) => inDepartment.some((d) => String(d) === String(id)));
  }
  if (ids !== null) filter.employee = { $in: ids };
  filter.$or = [{ overallStatus: { $ne: "Draft" } }, ...(req.employee ? [{ employee: req.employee._id }] : [])];

  const reports = await DailyReport.find(filter)
    .populate(reportPopulateOptions)
    .sort({ reportDate: -1, createdAt: -1 })
    .limit(500);
  return res.json(reports);
});

// =====================================
// WEEKLY / MONTHLY REPORT (darReport.js), JSON or ?format=csv
// =====================================

export const darSummary = wrap(async (req, res) => {
  const report = await buildDarReport(req.query || {}, { permissions: req.permissions, employee: req.employee });
  if (req.query?.format === "csv") return sendCsv(res, `dar-report-${report.from}-to-${report.to}.csv`, darReportCsv(report));
  return res.json(report);
});
// =====================================
// ONE REPORT (in scope; a draft only for its owner)
// =====================================

export const getReport = wrap(async (req, res) => {
  objectId(req.params.id, { label: "Report", required: true });
  const report = await DailyReport.findById(req.params.id);
  const own = report && req.employee && String(report.employee) === String(req.employee._id);
  if (!report || (!own && report.overallStatus === "Draft")) return res.status(404).json({ message: "Report not found." });
  const { employeeIds } = await darScope(req);
  if (!inScope(employeeIds, report.employee)) return res.status(404).json({ message: "Report not found." });
  await report.populate([...reportPopulateOptions, { path: "attachments.uploadedBy", select: "name" }]);
  const json = report.toJSON();
  return res.json({ report: { ...json, attachments: (json.attachments || []).filter((file) => !file.removedAt) } });
});

// =====================================
// MANAGER REVIEWS A TASK
// =====================================

export const reviewTask = wrap(async (req, res) => {
  if (!req.employee) {
    return res.status(403).json({
      message: "Manager employee profile not found.",
    });
  }

  const {
    action,
    remarks = "",
  } = req.body || {};

  const {
    id,
    taskEntryId,
  } = req.params;

  if (!REVIEW_ACTIONS.includes(action)) {
    return res.status(400).json({
      message: "Invalid review action.",
    });
  }

  if (
    !isStr(remarks) ||
    remarks.length > 1000
  ) {
    return res.status(400).json({
      message:
        "Review remarks must be a string of maximum 1000 characters.",
    });
  }

  if (
    !mongoose.isValidObjectId(id) ||
    !mongoose.isValidObjectId(taskEntryId)
  ) {
    return res.status(400).json({
      message: "Invalid report or task ID.",
    });
  }

  const report = await DailyReport.findById(id);

  if (!report) {
    return res.status(404).json({
      message: "DAR not found.",
    });
  }

  if (
    !REPORT_REVIEWABLE_STATUSES.includes(
      report.overallStatus
    )
  ) {
    return res.status(400).json({
      message:
        "This DAR is not currently available for review.",
    });
  }

  // In scope (team or organisation), never one's own.
  const { level, employeeIds } = await darScope(req);
  if (level === "own") {
    return res.status(403).json({ message: "You cannot review reports outside your reporting hierarchy." });
  }
  assertInScope(employeeIds, report.employee, "You cannot review reports outside your reporting hierarchy.");
  assertNotOwnRecord(req.employee, report.employee);

  const taskEntry = report.tasks.id(taskEntryId);

  if (!taskEntry) {
    return res.status(404).json({
      message: "Task entry not found in this DAR.",
    });
  }

  const review = taskEntry.review;
  const now = new Date();

  if (
    !review ||
    review.status !== "Pending"
  ) {
    return res.status(400).json({
      message:
        "This task has already been reviewed or is not pending.",
    });
  }

  if (
    review.deadline &&
    now > review.deadline
  ) {
    return res.status(403).json({
      message:
        "Review deadline expired. HR must reopen this review.",
    });
  }

  if (
    review.reopenUntil &&
    now > review.reopenUntil
  ) {
    return res.status(403).json({
      message:
        "The HR reopening period has expired.",
    });
  }

  review.status = action;
  review.reviewedBy = req.employee._id;
  review.reviewedAt = now;
  review.remarks = remarks.trim();

  review.reviewHistory.push({
    action,
    performedBy: req.employee._id,
    remarks: remarks.trim(),
    timestamp: now,
  });

  updateOverallStatus(report);

  await report.save();
  await populateReport(report);

  return res.json({
    message:
      `Task review ${action.toLowerCase()} successfully.`,
    report,
  });
});

// =====================================
// HR/ADMIN REOPENS AN OVERDUE REVIEW
// =====================================

export const reopenTaskReview = wrap(
  async (req, res) => {
    const {
      id,
      taskEntryId,
    } = req.params;

    if (
      !mongoose.isValidObjectId(id) ||
      !mongoose.isValidObjectId(taskEntryId)
    ) {
      return res.status(400).json({
        message: "Invalid report or task ID.",
      });
    }

    const report = await DailyReport.findById(id);

    if (!report) {
      return res.status(404).json({
        message: "DAR not found.",
      });
    }

    if (
      !REPORT_REVIEWABLE_STATUSES.includes(
        report.overallStatus
      )
    ) {
      return res.status(400).json({
        message:
          "Only submitted, under-review or revision-required DARs can be reopened.",
      });
    }

    const taskEntry = report.tasks.id(taskEntryId);

    if (!taskEntry) {
      return res.status(404).json({
        message: "Task entry not found in this DAR.",
      });
    }

    const review = taskEntry.review;
    const now = new Date();

    if (
      !review ||
      review.status !== "Pending"
    ) {
      return res.status(400).json({
        message: "Only pending reviews can be reopened.",
      });
    }

    if (
      !review.deadline ||
      now <= review.deadline
    ) {
      return res.status(400).json({
        message:
          "This review deadline has not expired yet.",
      });
    }

    const requestedHours = Number(
      req.body?.hours ??
      process.env.DAR_REOPEN_HOURS ??
      24
    );

    if (
      !Number.isFinite(requestedHours) ||
      requestedHours <= 0 ||
      requestedHours > 168
    ) {
      return res.status(400).json({
        message:
          "Reopen duration must be between 1 and 168 hours.",
      });
    }

    const reopenUntil = new Date(
      now.getTime() +
      requestedHours * 60 * 60 * 1000
    );

    review.reopenedAt = now;
    review.reopenUntil = reopenUntil;
    review.deadline = reopenUntil;

    review.reviewHistory.push({
      action: "Reopened",
      performedBy: req.employee?._id || null,
      remarks:
        `HR reopened review for ${requestedHours} hours.`,
      timestamp: now,
    });

    await report.save();
    await populateReport(report);

    return res.json({
      message: "DAR review reopened successfully.",
      reopenUntil,
      report,
    });
  }
);
