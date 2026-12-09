// Task templates and task assignments.
// Mounted from routes/index.js (order matters there).
import { Router } from "express";

import { protect, requireEmployeeProfile } from "../middleware/auth.js";
import { createUpload } from "../middleware/uploadFactory.js";
import { requireAnyPermission, requirePermission } from "../middleware/permission.js";
import * as task from "../modules/tasks/controllers/task.js";
import * as taskAssignment from "../modules/tasks/controllers/taskAssignment.js";
import * as taskDetail from "../modules/tasks/controllers/taskDetail.js";

const r = Router();

// =====================================
// TASK TEMPLATES
// =====================================

// Templates: task.manage creates and edits them and sees them all; task.read
// sees those for the user's department and designation.
const manageTaskTemplates = requirePermission("task.manage");
r.post("/tasks", protect, manageTaskTemplates, task.createTask);
r.get("/tasks", protect, requireAnyPermission("task.read", "task.manage"), task.listTasks);
r.put("/tasks/:id", protect, manageTaskTemplates, task.updateTask);
r.patch("/tasks/:id/deactivate", protect, manageTaskTemplates, task.deactivateTask);

// =====================================
// EMPLOYEE TASK ASSIGNMENTS
// =====================================
// Scope (taskAssignmentRules): task_assignment.org.read everyone,
// task_assignment.team.read own and the reporting tree, otherwise own
// (and tasks the user helps on). Create: self-assign, or assign to
// someone in scope.
const readTasks = requireAnyPermission("task_assignment.read", "task_assignment.team.read", "task_assignment.org.read");
const reviewTasks = requireAnyPermission("task_assignment.review");
const progressTasks = requirePermission("task_assignment.progress");

r.post("/task-assignments", protect, requireAnyPermission("task_assignment.create"), taskAssignment.createAssignment);
r.get("/task-assignments", protect, readTasks, taskAssignment.listAssignments);

// Edit (title, description, priority, dates) and reopen a completed task:
// the assigner only; a completed task can't be edited
r.patch("/task-assignments/:id", protect, requireAnyPermission("task_assignment.create"), taskAssignment.editAssignment);
r.patch("/task-assignments/:id/reopen", protect, requireAnyPermission("task_assignment.create"), taskAssignment.reopenAssignment);
// Helpers added or removed directly by the assigner (people in their scope)
r.post("/task-assignments/:id/helpers", protect, requireAnyPermission("task_assignment.create"), taskAssignment.addHelper);
r.delete("/task-assignments/:id/helpers/:employeeId", protect, requireAnyPermission("task_assignment.create"), taskAssignment.removeHelper);

// One task with its history, comments and files (anyone who can see it);
// comments by anyone who can see it; files by the assignee, a helper or
// the assigner (not once completed), removed by whoever added them
const taskAttachmentUpload = createUpload({ subdir: taskDetail.TASK_ATTACHMENT_DIR }).single("file");
r.get("/task-assignments/:id", protect, readTasks, taskDetail.getAssignment);
r.post("/task-assignments/:id/comments", protect, readTasks, taskDetail.addComment);
r.post("/task-assignments/:id/attachments", protect, readTasks, taskAttachmentUpload, taskDetail.uploadAttachment);
r.get("/task-assignments/:id/attachments/:attachmentId", protect, readTasks, taskDetail.downloadAttachment);
r.delete("/task-assignments/:id/attachments/:attachmentId", protect, readTasks, taskDetail.removeAttachment);

// Progress: the assignee or a helper. Breakdown steps: also their manager
// or HR (breakdownEditorRole decides in the handler)
r.patch("/task-assignments/:id/progress", protect, progressTasks, requireEmployeeProfile, taskAssignment.updateProgress);
r.put("/task-assignments/:id/breakdown", protect, requireAnyPermission("task_assignment.progress", "task_assignment.review"), taskAssignment.saveBreakdown);

// Review remark on a breakdown step, and deactivation (in scope; never on
// one's own task, except deactivating one the user created)
r.patch("/task-assignments/:id/breakdown/:stepId/manager-remark", protect, reviewTasks, taskAssignment.saveManagerRemark);
r.patch("/task-assignments/:id/deactivate", protect, reviewTasks, taskAssignment.deactivateAssignment);

export default r;
