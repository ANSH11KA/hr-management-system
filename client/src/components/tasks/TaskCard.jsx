import { useState } from "react";
import {
  CalendarDays,
  Flag,
  TrendingUp,
  Trash2,
  FileText,
  ListChecks,
  ChevronDown,
} from "lucide-react";

import ProgressBar from "./ProgressBar";
import BreakdownAccordion from "./breakdown/BreakdownAccordion";
import {
  priorityStyles,
  statusStyles,
  getEmployeeName,
  getUserName,
  formatDate,
  isOverdue,
} from "./taskUtils";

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
  isEmployee,
  canDeactivate,
  onUpdateProgress,
  onDeactivate,
  onOpenBreakdown,
}) {
  const [open, setOpen] = useState(false);

  const overdue = isOverdue(task);
  const employeeName = getEmployeeName(task.assignedTo);
  const assignedByName = getUserName(task.assignedBy);

  const steps = task.breakdown || [];
  const doneSteps = steps.filter((s) => s.status === "Completed").length;
  const blockedSteps = steps.filter(
    (s) => s.blocker?.hasBlocker && s.blocker?.status === "Open"
  ).length;

  const showUpdate = isEmployee && task.status !== "Completed";

  return (
    <div
      className={`rounded-xl border border-l-4 border-slate-200 bg-white shadow-sm transition hover:shadow-md ${
        priorityEdge[task.priority] || priorityEdge.Medium
      }`}
    >
      {/* MAIN ROW (aligned columns on desktop, stacked on mobile) */}

      <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-2 px-3 py-2.5 lg:grid-cols-[auto_minmax(0,2.4fr)_minmax(0,1.1fr)_minmax(0,0.9fr)_140px_auto]">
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

        {/* title, description, badges */}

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
              {steps.length
                ? `${doneSteps}/${steps.length} steps done`
                : "No breakdown yet"}
            </button>

            {blockedSteps > 0 && (
              <span className={`${badge} bg-red-100 text-red-700`}>
                {blockedSteps} blocked
              </span>
            )}
          </div>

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

        {/* assigned to / by */}

        <div className="col-start-2 flex min-w-0 items-center gap-2 lg:col-start-auto">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-blue-100 text-xs font-bold text-blue-700">
            {getInitials(employeeName)}
          </span>

          <div className="min-w-0">
            <p
              title="Assigned to"
              className="truncate text-sm font-semibold text-slate-700"
            >
              {employeeName}
            </p>
            <p
              title="Assigned by"
              className="truncate text-xs text-slate-400"
            >
              by {assignedByName}
            </p>
          </div>
        </div>

        {/* due / created */}

        <div className="col-start-2 flex items-center gap-2 lg:col-start-auto">
          <CalendarDays
            size={15}
            className={`shrink-0 ${overdue ? "text-red-500" : "text-amber-500"}`}
          />

          <div className="min-w-0">
            <p
              title="Due date"
              className={`text-sm font-semibold ${
                overdue ? "text-red-600" : "text-slate-700"
              }`}
            >
              {formatDate(task.dueDate)}
            </p>
            <p title="Created on" className="text-xs text-slate-400">
              Created {formatDate(task.createdAt)}
            </p>
          </div>
        </div>

        {/* progress */}

        <div className="col-start-2 lg:col-start-auto">
          <ProgressBar value={task.progress ?? 0} />
        </div>

        {/* actions */}

        {(showUpdate || canDeactivate) && (
          <div className="col-start-2 flex items-center gap-1.5 lg:col-start-auto">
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
          <BreakdownAccordion
            steps={steps}
            isEmployee={isEmployee}
            taskLocked={task.status === "Completed"}
            onOpenBreakdown={() => onOpenBreakdown(task)}
          />
        </div>
      )}
    </div>
  );
}
