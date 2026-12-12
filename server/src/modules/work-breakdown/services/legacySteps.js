// Old one-level task steps (TaskAssignment.breakdown) -> work breakdown
// entries (docs/WORK_BREAKDOWN.md, D1). Pure: no database. Used by
// scripts/migrateTaskStepsToWorkEntries.js.
//
// One top-level entry per step:
//   text            the step's title (or "Step N")
//   date, times     the step's date, start and end
//   employeeRemark  description, status and blocker, then the old remark
//   managerRemark   the old manager remark and when (who wasn't recorded)
//   legacyStep      the step's _id and its full original content
// A step without a real date or with end not after start is skipped and
// stays visible under "Earlier steps".

import { LIMITS, minutesBetween } from "./workEntryRules.js";

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

const plain = (value) => (value && typeof value.toObject === "function" ? value.toObject() : value);

const clip = (text, max) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

// The remark: the step's description, status and blocker, and its old
// employee remark, as labelled lines.
export const remarkOf = (step) => {
  const lines = [];
  if (step.description?.trim()) lines.push(step.description.trim());
  if (step.status) lines.push(`Status: ${step.status}`);
  const blocker = step.blocker || {};
  if (blocker.hasBlocker) {
    const parts = [blocker.description, blocker.resolutionPlan && `plan: ${blocker.resolutionPlan}`, blocker.status && `(${blocker.status})`, blocker.resolutionNote && `resolved: ${blocker.resolutionNote}`]
      .filter(Boolean)
      .join(" ");
    lines.push(`Blocker: ${parts || "yes"}`);
  }
  if (step.employeeRemark?.trim()) lines.push(`Employee remark: ${step.employeeRemark.trim()}`);
  return clip(lines.join("\n"), LIMITS.remark);
};

// { entry } or { skip: reason }. ownerUserId: the assignee's User _id.
export const stepToEntry = (task, rawStep, index, { ownerUserId }) => {
  const step = plain(rawStep) || {};
  if (!step._id) return { skip: "the step has no id" };
  if (!ownerUserId) return { skip: "the assignee has no user account" };
  if (!DATE.test(step.date || "")) return { skip: "no valid date" };
  if (!TIME.test(step.startTime || "") || !TIME.test(step.endTime || "")) return { skip: "no valid start and end time" };
  const minutes = minutesBetween(step.startTime, step.endTime);
  if (!(minutes > 0)) return { skip: "end time is not after the start time" };

  const when = step.createdAt || task.createdAt || new Date();
  return {
    entry: {
      parentType: "task",
      task: task._id,
      owner: task.assignedTo,
      parentEntry: null,
      depth: 1,
      ancestors: [],
      text: clip(step.title?.trim() || `Step ${index + 1}`, LIMITS.text),
      date: step.date,
      startTime: step.startTime,
      endTime: step.endTime,
      minutes,
      helped: false,
      helpers: [],
      employeeRemark: remarkOf(step),
      managerRemark: clip(step.managerRemark?.trim() || "", LIMITS.remark),
      managerRemarkBy: null,
      managerRemarkAt: step.managerRemark?.trim() ? step.managerRemarkAt || null : null,
      createdBy: ownerUserId,
      createdByEmployee: task.assignedTo,
      createdAt: when,
      updatedBy: ownerUserId,
      updatedAt: step.updatedAt || when,
      legacyStep: { step: step._id, data: step },
    },
  };
};
