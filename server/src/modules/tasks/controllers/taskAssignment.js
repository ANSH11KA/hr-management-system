
import mongoose from "mongoose";

import TaskAssignment from "../../../modules/tasks/models/TaskAssignment.js";
import Employee from "../../../modules/employees/models/Employee.js";
import { wrap } from "../../../shared/utils/wrap.js";

const isStr = (value) => typeof value === "string";

const PRIORITIES = ["Low", "Medium", "High", "Urgent"];

const STATUSES = [
  "Pending",
  "In Progress",
  "Completed",
  "On Hold",
];

// =====================================
// GET ALL DIRECT AND INDIRECT REPORTS
// =====================================

const getSubordinateIds = async (managerId) => {
  const visited = new Set([String(managerId)]);
  const subordinateIds = [];

  let currentLevel = [managerId];

  while (currentLevel.length > 0) {
    const employees = await Employee.find({
      manager: { $in: currentLevel },
      employmentStatus: { $in: ["active", "probation"] },
    }).select("_id");

    const nextLevel = [];

    for (const employee of employees) {
      const id = String(employee._id);

      if (!visited.has(id)) {
        visited.add(id);
        subordinateIds.push(employee._id);
        nextLevel.push(employee._id);
      }
    }

    currentLevel = nextLevel;
  }

  return subordinateIds;
};

// =====================================
// CREATE TASK ASSIGNMENT
// Admin: Any employee
// Manager: Direct and indirect reports
// =====================================

export const createAssignment = wrap(async (req, res) => {
  const {
    title,
    description,
    assignedTo,
    dueDate,
    priority = "Medium",
  } = req.body || {};

  if (!isStr(title) || !title.trim()) {
    return res.status(400).json({
      message: "Task title is required",
    });
  }

  if (title.trim().length > 150) {
    return res.status(400).json({
      message: "Task title cannot exceed 150 characters",
    });
  }

  if (
    description !== undefined &&
    !isStr(description)
  ) {
    return res.status(400).json({
      message: "Invalid task description",
    });
  }

  if (
    isStr(description) &&
    description.trim().length > 2000
  ) {
    return res.status(400).json({
      message: "Description cannot exceed 2000 characters",
    });
  }

  if (!dueDate || !Number.isFinite(new Date(dueDate).getTime())) {
    return res.status(400).json({
      message: "A valid task deadline is required",
    });
  }

  if (!PRIORITIES.includes(priority)) {
    return res.status(400).json({
      message: "Invalid task priority",
    });
  }

  const isSelfAssigned = req.user.role === "employee";
  let employee;

  // Employee can create tasks only for their own profile.
  // Ignore any assignedTo value sent by the frontend.
  if (isSelfAssigned) {
    if (!req.employee) {
      return res.status(403).json({
        message: "Employee profile not found. Please contact HR.",
      });
    }

    employee = req.employee;

    if (
      !["active", "probation"].includes(employee.employmentStatus)
    ) {
      return res.status(403).json({
        message: "Only active or probation employees can create tasks",
      });
    }
  }

  // Admin and Manager can select an employee.
  else if (
    req.user.role === "hr" ||
    req.user.role === "manager"
  ) {
    if (
      !assignedTo ||
      !mongoose.Types.ObjectId.isValid(assignedTo)
    ) {
      return res.status(400).json({
        message: "A valid employee must be selected",
      });
    }

    employee = await Employee.findById(assignedTo);

    if (
      !employee ||
      !["active", "probation"].includes(employee.employmentStatus)
    ) {
      return res.status(404).json({
        message: "Active employee not found",
      });
    }

    // Manager can assign only to their reporting hierarchy.
    if (req.user.role === "manager") {
      if (!req.employee) {
        return res.status(403).json({
          message: "Manager employee profile not found",
        });
      }

      const subordinateIds = await getSubordinateIds(
        req.employee._id
      );

      const isSubordinate = subordinateIds.some(
        (id) => String(id) === String(employee._id)
      );

      if (!isSubordinate) {
        return res.status(403).json({
          message: "You can assign tasks only to your team members",
        });
      }
    }
  }

  else {
    return res.status(403).json({
      message: "You are not authorized to create tasks",
    });
  }

  const assignment = await TaskAssignment.create({
    title: title.trim(),
    description: description?.trim() || "",
    assignedTo: employee._id,
    assignedBy: req.user._id,
    dueDate: new Date(dueDate),
    priority,
    isSelfAssigned,
  });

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
// Admin: All assignments
// Manager: Team assignments
// Employee: Own assignments
// =====================================

export const listAssignments = wrap(async (req, res) => {
  const filter = {
    isActive: true,
  };

  if (req.user.role === "employee") {
    if (!req.employee) {
      return res.status(403).json({
        message: "Employee profile not found",
      });
    }

    filter.$or = [
      {
        assignedTo: req.employee._id,
      },
      {
        "helpers.employee": req.employee._id,
      },
    ];
  }

  else if (req.user.role === "manager") {
    if (!req.employee) {
      return res.status(403).json({
        message: "Manager employee profile not found",
      });
    }

    const subordinateIds = await getSubordinateIds(
      req.employee._id
    );

    filter.assignedTo = {
      $in: subordinateIds,
    };
  }

  else if (req.user.role !== "hr") {
    return res.status(403).json({
      message: "You are not authorized to view task assignments",
    });
  }

  // Optional status filter
  if (req.query.status) {
    if (!STATUSES.includes(req.query.status)) {
      return res.status(400).json({
        message: "Invalid task status filter",
      });
    }

    filter.status = req.query.status;
  }

  const assignments = await TaskAssignment.find(filter)
    .populate({
      path: "assignedTo",
      select: "employeeId personal department designation user",
      populate: {
        path: "user",
        select: "name email",
      },
    })
    .populate("assignedBy", "name email")
    .populate({
      path: "helpers.employee",
      select: "employeeId personal department designation user",
      populate: {
        path: "user",
        select: "name email",
      },
    })
    .populate("helpers.approvedBy", "name email")
    .sort({
      dueDate: 1,
      createdAt: -1,
     });
       return res.status(200).json({
    count: assignments.length,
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

  if (assignment.status === "Completed") {
    return res.status(400).json({
      message: "Completed tasks cannot be modified",
    });
  }

  if (status !== undefined) {
    assignment.status = status;
  }

  if (progress !== undefined) {
    assignment.progress = progress;
  }

  if (employeeRemarks !== undefined) {
    assignment.employeeRemarks = employeeRemarks.trim();
  }

  // Keep status and progress consistent.
  if (assignment.status === "Completed") {
    assignment.progress = 100;
    assignment.completedAt = new Date();
  } else {
    assignment.completedAt = null;
  }

  if (
    assignment.progress === 100 &&
    assignment.status !== "Completed"
  ) {
    return res.status(400).json({
      message: "Set task status to Completed when progress reaches 100%",
    });
  }

  assignment.activityHistory.push({
    actor: req.employee._id,
    action: "progress_updated",
    details: "Task progress, status, or employee remarks updated",
    createdAt: new Date(),
  });

  await assignment.save();

  const updatedAssignment = await TaskAssignment.findById(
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

  return res.status(200).json({
    message: "Task progress updated successfully",
    assignment: updatedAssignment,
  });
});



// =====================================
// SAVE EMPLOYEE TASK BREAKDOWN
// Employee: Own active assignment only
// Manager remarks are preserved from the database
// =====================================

export const saveBreakdown = wrap(async (req, res) => {
  if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
    return res.status(400).json({
      message: "Invalid task assignment ID",
    });
  }

  if (!req.employee) {
    return res.status(403).json({
      message: "Employee profile not found",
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
      message: "Active task assignment not found",
    });
  }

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
    };

    if (existingStep) {
      sanitizedStep._id = existingStep._id;
    }

    sanitizedSteps.push(sanitizedStep);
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

  assignment.activityHistory.push({
    actor: req.employee._id,
    action: "breakdown_updated",
    details: "Task breakdown updated",
    createdAt: new Date(),
  });

  await assignment.save();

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

  if (!["hr", "manager"].includes(req.user.role)) {
    return res.status(403).json({
      message: "You are not authorized to add manager remarks",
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

  if (req.user.role === "manager") {
    if (!req.employee) {
      return res.status(403).json({
        message: "Manager employee profile not found",
      });
    }

    const subordinateIds = await getSubordinateIds(
      req.employee._id
    );

    const isSubordinate = subordinateIds.some(
      (id) => String(id) === String(assignment.assignedTo)
    );

    if (!isSubordinate) {
      return res.status(403).json({
        message: "You can add remarks only to tasks assigned to your team members",
      });
    }
  }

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

  if (req.user.role === "manager") {
    if (!req.employee) {
      return res.status(403).json({
        message: "Manager employee profile not found",
      });
    }

    const subordinateIds = await getSubordinateIds(
      req.employee._id
    );

    const isSubordinate = subordinateIds.some(
      (id) => String(id) === String(assignment.assignedTo)
    );

    if (!isSubordinate) {
      return res.status(403).json({
        message: "You can deactivate tasks only for your team members",
      });
    }
  }

  assignment.isActive = false;
  await assignment.save();

  return res.status(200).json({
    message: "Task assignment deactivated successfully",
    assignment,
  });
});
