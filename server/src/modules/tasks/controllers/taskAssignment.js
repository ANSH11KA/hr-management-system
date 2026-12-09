
import mongoose from "mongoose";

import TaskAssignment from "../../../modules/tasks/models/TaskAssignment.js";
import TeamHelpRequest from "../models/TeamHelpRequest.js";
import { BREAKDOWN_POPULATE, withBreakdown } from "../services/breakdownPopulate.js";
import Employee from "../../../modules/employees/models/Employee.js";
import { wrap } from "../../../shared/utils/wrap.js";

import { todayStr } from "../../../shared/utils/time.js";
import { notifyTaskEvent } from "../services/taskNotifications.js";
import { dateStr, objectId, oneOf, text } from "../../../shared/validation/inputs.js";
import { getSubordinateIds, scopeLevel, scopedEmployeeIds } from "../../employees/services/teamScope.js";
import {
  ASSIGNABLE_STATUSES,
  TASK_PRIORITIES,
  TASK_SCOPE,
  TASK_STATUSES,
  assertCanAddHelper,
  assertCanDeactivateTask,
  assertCanEdit,
  assertCanRemoveHelper,
  assertCanReopen,
  assertCanReviewTask,
  assignedByKindFor,
  breakdownEditorRole,
  firstForeignHelpLink,
  stampStep,
  planProgressUpdate,
  checkAssignee,
  checkStatusChange,
  checkTaskDates,
  isSelfAssignment,
  pageOf,
  taskListFilter,
  visibleTasksFilter,
} from "../services/taskAssignmentRules.js";

const isStr = (value) => typeof value === "string";
const STATUSES = TASK_STATUSES;

// A history entry by the current user.
const historyEntry = (req, action, extra = {}) => ({
  actor: req.employee?._id || null,
  actorUser: req.user._id,
  action,
  createdAt: new Date(),
  ...extra,
});

// The employees whose tasks the user can see (req.permissions is set by
// the route).
const taskScope = (req) => scopedEmployeeIds({ permissions: req.permissions, employee: req.employee, ...TASK_SCOPE });

// =====================================
// CREATE TASK ASSIGNMENT
// Admin: Any employee
// Manager: Direct and indirect reports
// =====================================

export const createAssignment = wrap(async (req, res) => {
  const body = req.body || {};
  const title = text(body.title, { label: "Task title", max: 150, required: true });
  const description = text(body.description, { label: "Description", max: 2000 }) || "";
  const due = dateStr(body.dueDate, { label: "Due date", required: true });
  // Optional: defaults to today (IST).
  const startDate = dateStr(body.startDate, { label: "Start date" }) || todayStr();
  const priority = oneOf(body.priority, TASK_PRIORITIES, { label: "Priority" }) || "Medium";
  checkTaskDates({ startDate, due });

  // No assignee (or one's own profile): a self-assigned task. Anyone else
  // must be in the assigner's scope (taskAssignmentRules.checkAssignee).
  const { assignedTo } = body;
  const level = scopeLevel(req.permissions, TASK_SCOPE);
  let employee;
  let isSelfAssigned;

  if (isSelfAssignment(assignedTo, req.employee?._id)) {
    if (!req.employee) {
      return res.status(403).json({
        message: "Employee profile not found. Please contact HR.",
      });
    }

    if (!ASSIGNABLE_STATUSES.includes(req.employee.employmentStatus)) {
      return res.status(403).json({
        message: "Only active or probation employees can create tasks",
      });
    }

    employee = req.employee;
    isSelfAssigned = true;
  } else {
    objectId(assignedTo, { label: "Assigned employee", required: true });
    employee = await Employee.findById(assignedTo);
    const reportIds = level === "team" && req.employee ? await getSubordinateIds(req.employee._id) : [];
    ({ isSelfAssigned } = checkAssignee({ level, me: req.employee?._id, target: employee, reportIds }));
  }

  const assignment = await TaskAssignment.create({
    title,
    description,
    assignedTo: employee._id,
    assignedBy: req.user._id,
    assignedByKind: assignedByKindFor({ isSelfAssigned, level }),
    startDate,
    dueDate: new Date(due),
    priority,
    isSelfAssigned,
    activityHistory: [
      {
        actor: req.employee?._id || null,
        actorUser: req.user._id,
        action: "created",
        toStatus: "Pending",
        details: isSelfAssigned ? "Task created (self-assigned)" : "Task assigned",
      },
    ],
  });

  await notifyTaskEvent("assigned", assignment, { actorUser: req.user, actorEmployee: req.employee });

  const populatedAssignment = await TaskAssignment.findById(
    assignment._id
  )
    .populate({
      path: "assignedTo",
      select: "employeeId personal department designation user",
      populate: {
        path: "user",
        select: "name email",
      },
    })
    .populate("assignedBy", "name email");

  return res.status(201).json({
    message: "Task assigned successfully",
    assignment: populatedAssignment,
  });
});

// =====================================
// LIST TASK ASSIGNMENTS
// Scope from permissions (task_assignment.org/team.read), then the
// filters in taskAssignmentRules.taskListFilter; ?teamOf=<employee id>
// limits to that person's reporting tree; ?page and ?limit page it.
// =====================================

export const listAssignments = wrap(async (req, res) => {
  const { employeeIds } = await taskScope(req);
  const query = req.query || {};
  objectId(query.employee, { label: "Employee" });
  objectId(query.teamOf, { label: "Team" });
  const teamIds = query.teamOf ? await getSubordinateIds(query.teamOf, { includeInactive: true }) : null;
  const { page, limit, skip } = pageOf(query);

  const filter = {
    isActive: true,
    ...visibleTasksFilter({ employeeIds, employee: req.employee }),
    ...taskListFilter({ query, today: todayStr(), teamIds, employee: req.employee, user: req.user }),
  };

  const [assignments, total] = await Promise.all([
    TaskAssignment.find(filter)
      .populate({
        path: "assignedTo",
        select: "employeeId personal department designation user",
        populate: { path: "user", select: "name email" },
      })
      .populate("assignedBy", "name email")
      .populate({
        path: "helpers.employee",
        select: "employeeId personal department designation user",
        populate: { path: "user", select: "name email" },
      })
      .populate("helpers.approvedBy", "name email")
      .populate([...BREAKDOWN_POPULATE])
      .sort({ dueDate: 1, createdAt: -1 })
      .skip(skip)
      .limit(limit),
    TaskAssignment.countDocuments(filter),
  ]);

  return res.status(200).json({
    count: assignments.length,
    total,
    page,
    limit,
    assignments,
  });
});

// =====================================
// UPDATE EMPLOYEE TASK PROGRESS
// Employee can update only own tasks
// =====================================

export const updateProgress = wrap(async (req, res) => {
  if (!req.employee) {
    return res.status(403).json({
      message: "Employee profile not found",
    });
  }

  const {
    status,
    progress,
    employeeRemarks,
  } = req.body || {};

  if (
    status === undefined &&
    progress === undefined &&
    employeeRemarks === undefined
  ) {
    return res.status(400).json({
      message: "At least one field is required to update",
    });
  }

  if (
    status !== undefined &&
    !STATUSES.includes(status)
  ) {
    return res.status(400).json({
      message: "Invalid task status",
    });
  }

  if (
    progress !== undefined &&
    (
      !Number.isInteger(progress) ||
      progress < 0 ||
      progress > 100
    )
  ) {
    return res.status(400).json({
      message: "Progress must be an integer between 0 and 100",
    });
  }

  if (
    employeeRemarks !== undefined &&
    !isStr(employeeRemarks)
  ) {
    return res.status(400).json({
      message: "Invalid employee remarks",
    });
  }

  if (
    isStr(employeeRemarks) &&
    employeeRemarks.trim().length > 1000
  ) {
    return res.status(400).json({
      message: "Remarks cannot exceed 1000 characters",
    });
  }
  const assignment = await TaskAssignment.findOne({
    _id: req.params.id,
    isActive: true,
    $or: [
      {
        assignedTo: req.employee._id,
      },
      {
        "helpers.employee": req.employee._id,
      },
    ],
  });

  if (!assignment) {
    return res.status(404).json({
      message: "Assigned task not found",
    });
  }

  // Allowed status changes only; a completed task is locked.
  const from = assignment.status;
  const plan = planProgressUpdate(assignment, { status, progress });
  const progressChanged = plan.progress !== assignment.progress;

  assignment.status = plan.status;
  assignment.progress = plan.progress;
  assignment.completedAt = plan.completedAt;

  if (employeeRemarks !== undefined) {
    assignment.employeeRemarks = employeeRemarks.trim();
  }

  if (plan.statusChanged) {
    assignment.activityHistory.push(
      historyEntry(req, "status_changed", { fromStatus: from, toStatus: plan.status, details: `${from} → ${plan.status}` })
    );
  }

  if (progressChanged || employeeRemarks !== undefined) {
    assignment.activityHistory.push(
      historyEntry(req, "progress_updated", {
        details: progressChanged ? `Progress ${plan.progress}%` : "Remarks updated",
      })
    );
  }

  await assignment.save();

  if (plan.statusChanged) {
    await notifyTaskEvent("status_changed", assignment, { actorUser: req.user, actorEmployee: req.employee, fromStatus: from, toStatus: plan.status });
  }

  const updatedAssignment = await withBreakdown(TaskAssignment.findById(
    assignment._id
  )
    .populate({
      path: "assignedTo",
      select: "employeeId personal department designation user",
      populate: {
        path: "user",
        select: "name email",
      },
    })
    .populate("assignedBy", "name email"));

  return res.status(200).json({
    message: "Task progress updated successfully",
    assignment: updatedAssignment,
  });
});



// =====================================
// SAVE TASK BREAKDOWN
// The assignee or a helper, their manager (reporting tree) or HR
// (breakdownEditorRole). Each step records who added it and who last
// changed it; a step may link one of this task's help requests.
// Manager remarks are preserved from the database.
// =====================================

export const saveBreakdown = wrap(async (req, res) => {
  if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
    return res.status(400).json({
      message: "Invalid task assignment ID",
    });
  }

  if (!Array.isArray(req.body.steps)) {
    return res.status(400).json({
      message: "Breakdown steps must be an array",
    });
  }

  if (req.body.steps.length > 100) {
    return res.status(400).json({
      message: "A maximum of 100 breakdown steps is allowed",
    });
  }

  const assignment = await TaskAssignment.findOne({
    _id: req.params.id,
    isActive: true,
  });

  if (!assignment) {
    return res.status(404).json({
      message: "Active task assignment not found",
    });
  }

  const { employeeIds } = await taskScope(req);
  breakdownEditorRole({ permissions: req.permissions, employeeIds, employee: req.employee, assignment });
  const now = new Date();

  if (assignment.status === "Completed") {
    return res.status(400).json({
      message: "Completed tasks cannot be modified",
    });
  }

  const existingSteps = new Map(
    assignment.breakdown.map((step) => [
      String(step._id),
      step,
    ])
  );

  // Protect existing steps that contain manager remarks.
// A submitted breakdown cannot silently remove these steps.
const protectedStepIds = new Set(
  assignment.breakdown
    .filter((step) => step.managerRemark?.trim())
    .map((step) => String(step._id))
);

  const allowedStatuses = [
    "Incomplete",
    "In Progress",
    "Completed",
    "On Hold",
  ];

  const allowedBlockerStatuses = ["Open", "Resolved"];

  const sanitizedSteps = [];

  for (let index = 0; index < req.body.steps.length; index++) {
    const step = req.body.steps[index];

    if (!step || typeof step !== "object" || Array.isArray(step)) {
      return res.status(400).json({
        message: `Invalid breakdown step at position ${index + 1}`,
      });
    }

    const title =
      typeof step.title === "string" ? step.title.trim() : "";

    const description =
      typeof step.description === "string"
        ? step.description.trim()
        : "";

    const date =
      typeof step.date === "string" ? step.date.trim() : "";

    const startTime =
      typeof step.startTime === "string"
        ? step.startTime.trim()
        : "";

    const endTime =
      typeof step.endTime === "string"
        ? step.endTime.trim()
        : "";

    const status = step.status || "Incomplete";

    if (!title || title.length > 150) {
      return res.status(400).json({
        message: `Step ${index + 1}: Title is required and must not exceed 150 characters`,
      });
    }

    if (description.length > 1000) {
      return res.status(400).json({
        message: `Step ${index + 1}: Description must not exceed 1000 characters`,
      });
    }

    const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);

    if (!dateMatch) {
      return res.status(400).json({
        message: `Step ${index + 1}: Date must use YYYY-MM-DD format`,
      });
    }

    const year = Number(dateMatch[1]);
    const month = Number(dateMatch[2]);
    const day = Number(dateMatch[3]);
    const parsedDate = new Date(Date.UTC(year, month - 1, day));

    if (
      parsedDate.getUTCFullYear() !== year ||
      parsedDate.getUTCMonth() !== month - 1 ||
      parsedDate.getUTCDate() !== day
    ) {
      return res.status(400).json({
        message: `Step ${index + 1}: Invalid calendar date`,
      });
    }

    const timePattern = /^([01]\d|2[0-3]):[0-5]\d$/;

    if (!timePattern.test(startTime) || !timePattern.test(endTime)) {
      return res.status(400).json({
        message: `Step ${index + 1}: Start and end times must use HH:mm format`,
      });
    }

    if (endTime <= startTime) {
      return res.status(400).json({
        message: `Step ${index + 1}: End time must be later than start time`,
      });
    }

    if (!allowedStatuses.includes(status)) {
      return res.status(400).json({
        message: `Step ${index + 1}: Invalid status`,
      });
    }

    const blocker =
      step.blocker && typeof step.blocker === "object"
        ? step.blocker
        : {};

    if (
      step.blocker !== undefined &&
      (!step.blocker ||
        typeof step.blocker !== "object" ||
        Array.isArray(step.blocker))
    ) {
      return res.status(400).json({
        message: `Step ${index + 1}: Invalid blocker details`,
      });
    }

    const hasBlocker = blocker.hasBlocker ?? false;

    if (typeof hasBlocker !== "boolean") {
      return res.status(400).json({
        message: `Step ${index + 1}: Invalid blocker flag`,
      });
    }

    const blockerDescription =
      typeof blocker.description === "string"
        ? blocker.description.trim()
        : "";

    const resolutionPlan =
      typeof blocker.resolutionPlan === "string"
        ? blocker.resolutionPlan.trim()
        : "";

    const resolutionNote =
      typeof blocker.resolutionNote === "string"
        ? blocker.resolutionNote.trim()
        : "";

    const blockerStatus = blocker.status || "Open";

    if (
      blockerDescription.length > 1000 ||
      resolutionPlan.length > 1000 ||
      resolutionNote.length > 1000
    ) {
      return res.status(400).json({
        message: `Step ${index + 1}: Blocker fields must not exceed 1000 characters`,
      });
    }

    if (!allowedBlockerStatuses.includes(blockerStatus)) {
      return res.status(400).json({
        message: `Step ${index + 1}: Invalid blocker status`,
      });
    }

    const employeeRemark =
      typeof step.employeeRemark === "string"
        ? step.employeeRemark.trim()
        : "";

    if (employeeRemark.length > 1000) {
      return res.status(400).json({
        message: `Step ${index + 1}: Employee remark must not exceed 1000 characters`,
      });
    }

    // The help request this step links (an id, or the populated object
    // the client got back); checked against the task's requests below.
    const helpRequestRaw = step.helpRequest?._id ?? step.helpRequest ?? null;

    if (helpRequestRaw !== null && helpRequestRaw !== "" && !mongoose.Types.ObjectId.isValid(helpRequestRaw)) {
      return res.status(400).json({
        message: `Step ${index + 1}: Invalid help request`,
      });
    }

    const helpRequest = helpRequestRaw ? String(helpRequestRaw) : null;

    let existingStep = null;

    if (step._id !== undefined && step._id !== null) {
      if (!mongoose.Types.ObjectId.isValid(step._id)) {
        return res.status(400).json({
          message: `Step ${index + 1}: Invalid step ID`,
        });
      }

      existingStep = existingSteps.get(String(step._id));

      if (!existingStep) {
        return res.status(400).json({
          message: `Step ${index + 1}: Step does not belong to this assignment`,
        });
      }
    }
    // Protect the details of steps already reviewed by a manager.
if (existingStep?.managerRemark?.trim()) {
  const detailsChanged =
    title !== existingStep.title ||
    description !== existingStep.description ||
    date !== existingStep.date ||
    startTime !== existingStep.startTime ||
    endTime !== existingStep.endTime;

  if (detailsChanged) {
    return res.status(400).json({
      message:
        `Step ${index + 1}: Details cannot be changed after a manager has added a remark`,
    });
  }
}

    const sanitizedStep = {
      order: index + 1,
      title,
      description,
      date,
      startTime,
      endTime,
      status,
      blocker: {
        hasBlocker,
        description: blockerDescription,
        resolutionPlan,
        status: blockerStatus,
        resolutionNote,
      },
      employeeRemark,
      managerRemark: existingStep
        ? existingStep.managerRemark
        : "",
      managerRemarkAt: existingStep
        ? existingStep.managerRemarkAt
        : null,
      managerRemarkBy: existingStep
        ? existingStep.managerRemarkBy
        : null,
      helpRequest,
    };

    if (existingStep) {
      sanitizedStep._id = existingStep._id;
    }

    sanitizedSteps.push(
      stampStep({ step: sanitizedStep, existing: existingStep, userId: req.user._id, now })
    );
  }

  const submittedStepIds = new Set(
  sanitizedSteps
    .filter((step) => step._id)
    .map((step) => String(step._id))
);

const removedProtectedStep = [...protectedStepIds].some(
  (stepId) => !submittedStepIds.has(stepId)
);

if (removedProtectedStep) {
  return res.status(400).json({
    message: "Steps containing manager remarks cannot be removed",
  });
}

  // Linked help requests must be this task's own.
  const linkedHelp = sanitizedSteps.map((step) => step.helpRequest);

  if (linkedHelp.some(Boolean)) {
    const taskRequests = await TeamHelpRequest.find({
      task: assignment._id,
      _id: { $in: linkedHelp.filter(Boolean) },
    })
      .select("_id")
      .lean();
    const foreign = firstForeignHelpLink(linkedHelp, taskRequests.map((request) => request._id));

    if (foreign) {
      return res.status(400).json({
        message: `Step ${foreign}: That help request isn't one of this task's.`,
      });
    }
  }

  // Store the steps. (This line was missing since 4 Dec 2026, commit
  // 5f269b2: the save answered "saved" but kept nothing.)
  assignment.breakdown = sanitizedSteps;

  assignment.activityHistory.push({
    actor: req.employee?._id ?? null,
    actorUser: req.user._id,
    action: "breakdown_updated",
    details: "Task breakdown updated",
    createdAt: now,
  });

  await assignment.save();
  await TaskAssignment.populate(assignment, [...BREAKDOWN_POPULATE]);

  return res.status(200).json({
    message: "Task breakdown saved successfully",
    breakdown: assignment.breakdown,
  });
});


// =====================================
// SAVE MANAGER / HR REMARK ON BREAKDOWN STEP
// HR: Any active assignment
// Manager: Their reporting hierarchy only
// =====================================

export const saveManagerRemark = wrap(async (req, res) => {
  if (
    !mongoose.Types.ObjectId.isValid(req.params.id) ||
    !mongoose.Types.ObjectId.isValid(req.params.stepId)
  ) {
    return res.status(400).json({
      message: "Invalid task assignment ID or breakdown step ID",
    });
  }

  if (
    typeof req.body.managerRemark !== "string" ||
    req.body.managerRemark.trim().length > 1000
  ) {
    return res.status(400).json({
      message: "Manager remark must be a string of up to 1000 characters",
    });
  }

  const assignment = await TaskAssignment.findOne({
    _id: req.params.id,
    isActive: true,
  });

  if (!assignment) {
    return res.status(404).json({
      message: "Active task assignment not found",
    });
  }

  const { employeeIds } = await taskScope(req);
  assertCanReviewTask({ employeeIds, employee: req.employee, assignment });

  const step = assignment.breakdown.id(req.params.stepId);

  if (!step) {
    return res.status(404).json({
      message: "Breakdown step not found",
    });
  }

  step.managerRemark = req.body.managerRemark.trim();
  step.managerRemarkAt = new Date();
  step.managerRemarkBy = req.user._id;

  await assignment.save();
  await TaskAssignment.populate(assignment, [...BREAKDOWN_POPULATE]);

  return res.status(200).json({
    message: "Manager remark saved successfully",
    breakdown: assignment.breakdown,
  });
});

// =====================================
// DEACTIVATE TASK ASSIGNMENT
// Admin: Any assignment
// Manager: Their reporting hierarchy only
// =====================================

export const deactivateAssignment = wrap(async (req, res) => {
  if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
    return res.status(400).json({
      message: "Invalid task assignment ID",
    });
  }

  const assignment = await TaskAssignment.findById(
    req.params.id
  );

  if (!assignment || !assignment.isActive) {
    return res.status(404).json({
      message: "Active task assignment not found",
    });
  }

  const { employeeIds } = await taskScope(req);
  assertCanDeactivateTask({ employeeIds, employee: req.employee, user: req.user, assignment });

  assignment.isActive = false;
  assignment.activityHistory.push(historyEntry(req, "deactivated", { details: "Task deactivated" }));
  await assignment.save();

  return res.status(200).json({
    message: "Task assignment deactivated successfully",
    assignment,
  });
});

// =====================================
// EDIT A TASK (the assigner; not once completed)
// Title, description, priority, start date and due date.
// =====================================

const populateTask = (query) =>
  withBreakdown(query)
    .populate({
      path: "assignedTo",
      select: "employeeId personal department designation user",
      populate: { path: "user", select: "name email" },
    })
    .populate("assignedBy", "name email")
    .populate({
      path: "helpers.employee",
      select: "employeeId personal department designation user",
      populate: { path: "user", select: "name email" },
    });

const EDITABLE = ["title", "description", "priority", "startDate", "dueDate", "assignerRemarks"];

export const editAssignment = wrap(async (req, res) => {
  objectId(req.params.id, { label: "Task", required: true });
  const body = req.body || {};

  const changes = {};
  const title = text(body.title, { label: "Task title", max: 150 });
  if (title !== undefined) {
    if (!title) return res.status(400).json({ message: "Task title is required." });
    changes.title = title;
  }
  const description = text(body.description, { label: "Description", max: 2000 });
  if (description !== undefined) changes.description = description;
  const priority = oneOf(body.priority, TASK_PRIORITIES, { label: "Priority" });
  if (priority !== undefined) changes.priority = priority;
  const startDate = dateStr(body.startDate, { label: "Start date" });
  if (startDate !== undefined) changes.startDate = startDate;
  const due = dateStr(body.dueDate, { label: "Due date" });
  if (due !== undefined) changes.dueDate = due;
  const remarks = text(body.assignerRemarks, { label: "Remarks", max: 1000 });
  if (remarks !== undefined) changes.assignerRemarks = remarks;

  if (!Object.keys(changes).length) {
    return res.status(400).json({ message: `Send at least one of: ${EDITABLE.join(", ")}.` });
  }

  const assignment = await TaskAssignment.findOne({ _id: req.params.id, isActive: true });
  if (!assignment) return res.status(404).json({ message: "Active task assignment not found" });
  assertCanEdit(assignment, req.user);

  // An edited task must have a start date (older tasks may not have one).
  const nextStart = changes.startDate ?? assignment.startDate;
  const nextDue = changes.dueDate ?? todayStr(assignment.dueDate);
  if (!nextStart) return res.status(400).json({ message: "Start date is required." });
  checkTaskDates({ startDate: nextStart, due: nextDue });

  const changed = [];
  for (const [field, value] of Object.entries(changes)) {
    const current = field === "dueDate" ? todayStr(assignment.dueDate) : assignment[field];
    if (current === value) continue;
    assignment[field] = field === "dueDate" ? new Date(value) : value;
    changed.push(field);
  }
  if (!assignment.startDate) assignment.startDate = nextStart;

  if (changed.length) {
    assignment.activityHistory.push(historyEntry(req, "edited", { details: `Changed: ${changed.join(", ")}` }));
    await assignment.save();
  }

  const updated = await populateTask(TaskAssignment.findById(assignment._id));
  return res.json({ message: changed.length ? "Task updated" : "Nothing changed", assignment: updated });
});

// =====================================
// REOPEN A COMPLETED TASK (the assigner only), with a reason
// =====================================

export const reopenAssignment = wrap(async (req, res) => {
  objectId(req.params.id, { label: "Task", required: true });
  const reason = text(req.body?.reason, { label: "Reason", min: 5, max: 500, required: true });

  const assignment = await TaskAssignment.findOne({ _id: req.params.id, isActive: true });
  if (!assignment) return res.status(404).json({ message: "Active task assignment not found" });
  assertCanReopen(assignment, req.user);

  assignment.status = "In Progress";
  // Not done any more: progress below 100 so the assignee can update it.
  assignment.progress = Math.min(assignment.progress ?? 0, 99);
  assignment.completedAt = null;
  assignment.activityHistory.push(
    historyEntry(req, "reopened", { fromStatus: "Completed", toStatus: "In Progress", details: reason })
  );
  await assignment.save();
  await notifyTaskEvent("reopened", assignment, { actorUser: req.user, actorEmployee: req.employee, reason });

  const updated = await populateTask(TaskAssignment.findById(assignment._id));
  return res.json({ message: "Task reopened", assignment: updated });
});

// =====================================
// HELPERS ADDED OR REMOVED BY THE ASSIGNER
// (others join through a help request)
// =====================================

export const addHelper = wrap(async (req, res) => {
  objectId(req.params.id, { label: "Task", required: true });
  const helperId = objectId(req.body?.employeeId, { label: "Helper", required: true });

  const assignment = await TaskAssignment.findOne({ _id: req.params.id, isActive: true });
  if (!assignment) return res.status(404).json({ message: "Active task assignment not found" });

  const helper = await Employee.findById(helperId);
  const level = scopeLevel(req.permissions, TASK_SCOPE);
  const reportIds = level === "team" && req.employee ? await getSubordinateIds(req.employee._id) : [];
  assertCanAddHelper({ assignment, user: req.user, level, reportIds, helper });

  assignment.helpers.push({ employee: helper._id, approvedBy: req.user._id, approvedAt: new Date() });
  assignment.activityHistory.push(historyEntry(req, "helper_added", { details: `Helper added: ${helper.employeeId || helper._id}` }));
  await assignment.save();
  await notifyTaskEvent("helper_added", assignment, { actorUser: req.user, actorEmployee: req.employee, newHelperEmployeeId: helper._id });

  const updated = await populateTask(TaskAssignment.findById(assignment._id));
  return res.status(201).json({ message: "Helper added", assignment: updated });
});

export const removeHelper = wrap(async (req, res) => {
  objectId(req.params.id, { label: "Task", required: true });
  const helperId = objectId(req.params.employeeId, { label: "Helper", required: true });

  const assignment = await TaskAssignment.findOne({ _id: req.params.id, isActive: true });
  if (!assignment) return res.status(404).json({ message: "Active task assignment not found" });
  assertCanRemoveHelper({ assignment, user: req.user, helperId });

  assignment.helpers = assignment.helpers.filter((item) => String(item.employee) !== String(helperId));
  assignment.activityHistory.push(historyEntry(req, "helper_removed", { details: `Helper removed: ${helperId}` }));
  await assignment.save();

  const updated = await populateTask(TaskAssignment.findById(assignment._id));
  return res.json({ message: "Helper removed", assignment: updated });
});