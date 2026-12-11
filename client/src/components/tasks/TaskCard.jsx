import { useState } from "react";
import {
  CalendarDays,
  Flag,
  TrendingUp,
  Trash2,
  FileText,
  ListChecks,
  ChevronDown,
  UserCheck,
  Users,
  PanelRightOpen,
} from "lucide-react";

import ProgressBar from "./ProgressBar";
import WorkBreakdownTree from "../workBreakdown/WorkBreakdownTree";
import { summaryLabel } from "../workBreakdown/workBreakdownUtils";
import {
  priorityStyles,
  statusStyles,
  getEmployeeName,
  getUserName,
  formatDate,
  formatDateTime,
  isOverdue,
} from "./taskUtils";
import { assignedByLabel, canDeactivateTask, canWorkOn, isAssigneeOf } from "./taskAccess";

// Coloured left edge so priority can be scanned at a glance.
const priorityEdge = {
  Low: "border-l-slate-300",
  Medium: "border-l-blue-400",
  High: "border-l-orange-400",
  Urgent: "border-l-red-500",
};

const badge = "rounded-md px-2 py-0.5 text-[11px] font-semibold";

const getInitials = (name = "") =>
  name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0])
    .join("")
    .toUpperCase() || "?";

export default function TaskCard({
  task,
  perms,
  onOpenDetails,
  onUpdateProgress,
  onDeactivate,
  onRequestHelp,
  breakdownSummary,
  helpRequests,
  loadPeople,
  onBreakdownChanged,
}) {
  const [open, setOpen] = useState(false);

  const overdue = isOverdue(task);
  const employeeName = getEmployeeName(task.assignedTo);
  const assignedByName = getUserName(task.assignedBy);

  // Old one-level steps: shown read-only under the work breakdown.
  const steps = task.breakdown || [];
  const breakdownLabel =
    summaryLabel(breakdownSummary, { plan: true }) ||
    (steps.length ? `${steps.length} earlier ${steps.length === 1 ? "step" : "steps"}` : "No breakdown yet");
  const blockedSteps = steps.filter(
    (s) => s.blocker?.hasBlocker && s.blocker?.status === "Open"
  ).length;

  // Approved teammates helping on this task (returned by the API).
  const helperNames = (task.helpers || []).map((h) =>
    getEmployeeName(h.employee || h)
  );

  // Per task: the assignee and helpers work on it; only the assignee asks
  // for help; reviewers deactivate others' tasks (or their own, if they
  // created it).
  const works = canWorkOn(task, perms);
  const showUpdate = works && task.status !== "Completed";
  const showHelp = perms.canHelpRequest && isAssigneeOf(task, perms.userId) && task.status !== "Completed";
  const canDeactivate = canDeactivateTask(task, perms);

  return (
    <div
      className={`rounded-xl border border-l-4 border-slate-200 bg-white shadow-sm transition hover:shadow-md ${
        priorityEdge[task.priority] || priorityEdge.Medium
      }`}
    >
      {/* MAIN ROW (aligned columns on desktop, stacked on mobile) */}

      <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-2 px-3 py-2.5 lg:grid-cols-[auto_minmax(0,2.6fr)_minmax(0,1fr)_minmax(0,0.8fr)_140px_auto]">
        {/* arrow */}

        <button
          onClick={() => setOpen((prev) => !prev)}
          aria-expanded={open}
          title={open ? "Hide breakdown" : "Show breakdown"}
          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-blue-600"
        >
          <ChevronDown
            size={18}
            className={`transition-transform ${open ? "rotate-180" : ""}`}
          />
        </button>

        {/* title, description, badges, assigned-by line */}

        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h3
              title={task.title}
              className="truncate text-sm font-bold text-slate-800"
            >
              {task.title}
            </h3>

            {overdue && (
              <span className={`${badge} shrink-0 bg-red-100 text-red-700`}>
                Overdue
              </span>
            )}
          </div>

          <p
            title={task.description}
            className="truncate text-xs text-slate-500"
          >
            {task.description || "No description provided."}
          </p>

          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <span
              className={`${badge} ${
                priorityStyles[task.priority] || priorityStyles.Medium
              }`}
            >
              <Flag size={11} className="mr-1 inline" />
              {task.priority || "Medium"}
            </span>

            <span
              className={`${badge} ${
                statusStyles[task.status] || statusStyles.Pending
              }`}
            >
              {task.status || "Pending"}
            </span>

            <button
              onClick={() => setOpen(true)}
              className={`${badge} inline-flex items-center gap-1 bg-slate-100 text-slate-600 hover:bg-slate-200`}
            >
              <ListChecks size={11} />
              {breakdownLabel}
            </button>

            {blockedSteps > 0 && (
              <span className={`${badge} bg-red-100 text-red-700`}>
                {blockedSteps} blocked
              </span>
            )}

            {helperNames.length > 0 && (
              <span
                title={`Helpers: ${helperNames.join(", ")}`}
                className={`${badge} inline-flex max-w-[220px] items-center gap-1 bg-indigo-100 text-indigo-700`}
              >
                <Users size={11} className="shrink-0" />
                <span className="truncate">Helper: {helperNames.join(", ")}</span>
              </span>
            )}
          </div>

          <p
            title="Who assigned this task, and when"
            className="mt-1 flex items-center gap-1 text-[11px] text-slate-400"
          >
            <UserCheck size={11} className="shrink-0" />
            <span className="truncate">
              {assignedByLabel(task)}: {assignedByName} · {formatDateTime(task.createdAt)}
              {task.startDate ? ` · starts ${formatDate(task.startDate)}` : ""}
            </span>
          </p>

          {task.employeeRemarks && (
            <p
              title={task.employeeRemarks}
              className="mt-1 flex items-center gap-1 text-xs italic text-slate-500"
            >
              <FileText size={12} className="shrink-0" />
              <span className="truncate">{task.employeeRemarks}</span>
            </p>
          )}
        </div>

        {/* assigned to */}

        <div className="col-start-2 flex min-w-0 items-center gap-2 lg:col-start-auto">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-blue-100 text-xs font-bold text-blue-700">
            {getInitials(employeeName)}
          </span>

          <p
            title="Assigned to"
            className="truncate text-sm font-semibold text-slate-700"
          >
            {employeeName}
          </p>
        </div>

        {/* due date */}

        <div className="col-start-2 flex items-center gap-2 lg:col-start-auto">
          <CalendarDays
            size={15}
            className={`shrink-0 ${overdue ? "text-red-500" : "text-amber-500"}`}
          />

          <p
            title="Due date"
            className={`text-sm font-semibold ${
              overdue ? "text-red-600" : "text-slate-700"
            }`}
          >
            {formatDate(task.dueDate)}
          </p>
        </div>

        {/* progress */}

        <div className="col-start-2 lg:col-start-auto">
          <ProgressBar value={task.progress ?? 0} />
        </div>

        {/* actions */}

        {(
          <div className="col-start-2 flex flex-wrap items-center gap-1.5 lg:col-start-auto">
            <button
              onClick={() => onOpenDetails(task)}
              title="Details, comments, files and history"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <PanelRightOpen size={14} />
              Open
            </button>

            {showUpdate && (
              <button
                onClick={() => onUpdateProgress(task)}
                title="Update Progress"
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
              >
                <TrendingUp size={14} />
                Update
              </button>
            )}

            {showHelp && (
              <button
                onClick={() => onRequestHelp(task)}
                title="Request help from a team member"
                className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 px-2.5 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-50"
              >
                <Users size={14} />
                Help
              </button>
            )}

            {canDeactivate && (
              <button
                onClick={() => onDeactivate(task)}
                title="Deactivate"
                aria-label="Deactivate task"
                className="inline-flex items-center justify-center rounded-lg border border-red-200 p-1.5 text-red-600 hover:bg-red-50"
              >
                <Trash2 size={15} />
              </button>
            )}
          </div>
        )}
      </div>

      {/* BREAKDOWN ACCORDION */}

      {open && (
        <div className="rounded-b-xl border-t border-slate-100 bg-slate-50/70 p-3">
          <WorkBreakdownTree
            parent={{ task: task._id }}
            earlierSteps={steps}
            helpRequests={helpRequests}
            loadPeople={loadPeople}
            onChanged={onBreakdownChanged}
          />
        </div>
      )}
    </div>
  );
}
