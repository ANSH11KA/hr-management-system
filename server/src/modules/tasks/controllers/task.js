
import { wrap } from "../../../shared/utils/wrap.js";

import {
  createTask as createTaskService,
  listTasks as listTasksService,
  updateTask as updateTaskService,
  deactivateTask as deactivateTaskService,
} from "../services/taskService.js";

const isStr = value => typeof value === "string";

// Create a predefined task (Admin only)
export const createTask = wrap(async (req, res) => {
  const {
    title,
    description,
    departments,
    designations,
  } = req.body || {};

  if (!isStr(title) || !title.trim()) {
    return res.status(400).json({
      message: "Task title is required",
    });
  }

  if (description !== undefined && !isStr(description)) {
    return res.status(400).json({
      message: "Invalid task description",
    });
  }

  if (
    departments !== undefined &&
    (!Array.isArray(departments) || !departments.every(isStr))
  ) {
    return res.status(400).json({
      message: "Departments must be an array of strings",
    });
  }

  if (
    designations !== undefined &&
    (!Array.isArray(designations) || !designations.every(isStr))
  ) {
    return res.status(400).json({
      message: "Designations must be an array of strings",
    });
  }

  const task = await createTaskService({
    title: title.trim(),
    description: description?.trim() || "",
    departments: departments?.map(value => value.trim()) || [],
    designations: designations?.map(value => value.trim()) || [],
    createdBy: req.user._id,
  });

  res.status(201).json({
    message: "Task created successfully",
    task,
  });
});

// Get tasks applicable to the logged-in employee
export const listTasks = wrap(async (req, res) => {
  const tasks = await listTasksService({
    canManage: (req.permissions || []).includes("task.manage"),
    employee: req.employee,
  });

  if (tasks === null) {
    return res.status(403).json({
      message: "Employee profile not found",
    });
  }

  res.json(tasks);
});

// Update a predefined task (Admin only)
export const updateTask = wrap(async (req, res) => {
  const {
    title,
    description,
    departments,
    designations,
    isActive,
  } = req.body || {};

  const updates = {};

  if (title !== undefined) {
    if (!isStr(title) || !title.trim()) {
      return res.status(400).json({
        message: "Invalid task title",
      });
    }

    updates.title = title.trim();
  }

  if (description !== undefined) {
    if (!isStr(description)) {
      return res.status(400).json({
        message: "Invalid description",
      });
    }

    updates.description = description.trim();
  }

  if (departments !== undefined) {
    if (!Array.isArray(departments) || !departments.every(isStr)) {
      return res.status(400).json({
        message: "Invalid departments",
      });
    }

    updates.departments = departments.map(value => value.trim());
  }

  if (designations !== undefined) {
    if (!Array.isArray(designations) || !designations.every(isStr)) {
      return res.status(400).json({
        message: "Invalid designations",
      });
    }

    updates.designations = designations.map(value => value.trim());
  }

  if (isActive !== undefined) {
    if (typeof isActive !== "boolean") {
      return res.status(400).json({
        message: "isActive must be true or false",
      });
    }

    updates.isActive = isActive;
  }

  const task = await updateTaskService(req.params.id, updates);

  if (!task) {
    return res.status(404).json({
      message: "Task not found",
    });
  }

  res.json({
    message: "Task updated successfully",
    task,
  });
});

// Deactivate without deleting historical references
export const deactivateTask = wrap(async (req, res) => {
  const task = await deactivateTaskService(req.params.id);

  if (!task) {
    return res.status(404).json({
      message: "Task not found",
    });
  }

  res.json({
    message: "Task deactivated successfully",
    task,
  });
});
