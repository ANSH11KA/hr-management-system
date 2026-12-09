// One task in full (history, comments, files), and adding comments and
// files. Visibility as for the task list (taskAssignmentRules.canSeeTask).
import fs from "fs";

import TaskAssignment from "../models/TaskAssignment.js";
import { BREAKDOWN_POPULATE } from "../services/breakdownPopulate.js";
import { wrap } from "../../../shared/utils/wrap.js";
import { objectId, text } from "../../../shared/validation/inputs.js";
import { removeUploadedFile, resolveUploadPath } from "../../../middleware/uploadFactory.js";
import { notifyTaskEvent } from "../services/taskNotifications.js";
import { scopedEmployeeIds } from "../../employees/services/teamScope.js";
import {
  TASK_SCOPE,
  assertCanAttach,
  assertCanRemoveAttachment,
  assertCanSeeTask,
} from "../services/taskAssignmentRules.js";

export const TASK_ATTACHMENT_DIR = "task-attachments";

const taskScope = (req) => scopedEmployeeIds({ permissions: req.permissions, employee: req.employee, ...TASK_SCOPE });

const person = {
  select: "employeeId personal.firstName personal.lastName department designation user",
  populate: { path: "user", select: "name email" },
};

const loadVisible = async (req, { populate = false } = {}) => {
  objectId(req.params.id, { label: "Task", required: true });
  let query = TaskAssignment.findOne({ _id: req.params.id, isActive: true });
  if (populate) {
    query = query
      .populate({ path: "assignedTo", ...person })
      .populate({ path: "helpers.employee", ...person })
      .populate("assignedBy", "name email")
      .populate("helpers.approvedBy", "name email")
      .populate("activityHistory.actorUser", "name email")
      .populate("comments.author", "name email")
      .populate("attachments.uploadedBy", "name email")
      .populate([...BREAKDOWN_POPULATE]);
  }
  const assignment = await query;
  if (!assignment) throw Object.assign(new Error("Task not found"), { statusCode: 404 });
  const { employeeIds } = await taskScope(req);
  assertCanSeeTask({ employeeIds, employee: req.employee, assignment });
  return assignment;
};

const detail = (assignment) => {
  const json = typeof assignment.toJSON === "function" ? assignment.toJSON() : assignment;
  return { ...json, attachments: (json.attachments || []).filter((file) => !file.removedAt) };
};

export const getAssignment = wrap(async (req, res) => {
  const assignment = await loadVisible(req, { populate: true });
  res.json({ assignment: detail(assignment) });
});

export const addComment = wrap(async (req, res) => {
  const body = text(req.body?.text, { label: "Comment", max: 2000, required: true });
  const assignment = await loadVisible(req);

  assignment.comments.push({ author: req.user._id, authorEmployee: req.employee?._id || null, text: body });
  assignment.activityHistory.push({
    actor: req.employee?._id || null,
    actorUser: req.user._id,
    action: "comment_added",
    details: body.length > 120 ? `${body.slice(0, 117)}...` : body,
  });
  await assignment.save();
  await notifyTaskEvent("commented", assignment, { actorUser: req.user, actorEmployee: req.employee, comment: body });

  res.status(201).json({ message: "Comment added", comment: assignment.comments.at(-1) });
});

export const uploadAttachment = wrap(async (req, res) => {
  const file = req.file;
  try {
    if (!file) return res.status(400).json({ message: "Choose a file to upload." });
    const assignment = await loadVisible(req);
    assertCanAttach({ assignment, user: req.user, employee: req.employee });

    const originalName = String(file.originalname || "file").slice(0, 200);
    assignment.attachments.push({
      originalName,
      storedName: file.filename,
      mimeType: file.mimetype,
      size: file.size,
      uploadedBy: req.user._id,
    });
    assignment.activityHistory.push({
      actor: req.employee?._id || null,
      actorUser: req.user._id,
      action: "attachment_added",
      details: originalName,
    });
    await assignment.save();

    res.status(201).json({ message: "File added", attachment: assignment.attachments.at(-1) });
  } catch (error) {
    await removeUploadedFile(file);
    throw error;
  }
});

export const downloadAttachment = wrap(async (req, res) => {
  objectId(req.params.attachmentId, { label: "File", required: true });
  const assignment = await loadVisible(req);
  const attachment = assignment.attachments.id(req.params.attachmentId);
  if (!attachment || attachment.removedAt) return res.status(404).json({ message: "File not found" });

  const filePath = resolveUploadPath(TASK_ATTACHMENT_DIR, attachment.storedName);
  if (!filePath) return res.status(404).json({ message: "File not found" });
  try {
    await fs.promises.access(filePath, fs.constants.R_OK);
  } catch {
    return res.status(404).json({ message: "The file is missing." });
  }

  res.setHeader("Content-Type", attachment.mimeType || "application/octet-stream");
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("Content-Disposition", `inline; filename*=UTF-8''${encodeURIComponent(attachment.originalName || "file")}`);
  return res.sendFile(filePath);
});

export const removeAttachment = wrap(async (req, res) => {
  objectId(req.params.attachmentId, { label: "File", required: true });
  const assignment = await loadVisible(req);
  const attachment = assignment.attachments.id(req.params.attachmentId);
  assertCanRemoveAttachment({ assignment, attachment, user: req.user });

  attachment.removedAt = new Date();
  attachment.removedBy = req.user._id;
  assignment.activityHistory.push({
    actor: req.employee?._id || null,
    actorUser: req.user._id,
    action: "attachment_removed",
    details: attachment.originalName,
  });
  await assignment.save();

  const filePath = resolveUploadPath(TASK_ATTACHMENT_DIR, attachment.storedName);
  if (filePath) await removeUploadedFile({ path: filePath });

  res.json({ message: "File removed" });
});
