import { ClipboardList, Plus } from "lucide-react";

import TaskCard from "./TaskCard";

export default function TaskList({
  tasks,
  totalCount,
  perms,
  canAssign,
  firstTaskLabel = "Assign First Task",
  onAssignFirst,
  onOpenDetails,
  onUpdateProgress,
  onDeactivate,
  onRequestHelp,
  breakdownSummaries = {},
  helpRequestsOf = () => [],
  loadPeople,
  onBreakdownChanged,
}) {
  return (
    <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
      <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-2.5">
        <div className="flex min-w-0 items-baseline gap-2">
          <h2 className="text-sm font-bold text-slate-800">
            {perms.scope === "own" ? "My Tasks" : "Task Assignments"}
          </h2>

          <span className="text-xs text-slate-500">
            Showing {tasks.length} of {totalCount}
          </span>
        </div>

        <span className="shrink-0 rounded-md bg-blue-50 px-2 py-1 text-[11px] font-semibold text-blue-700">
          {perms.scope === "own" ? "My Work" : perms.scope === "team" ? "Team Work" : "Organization Work"}
        </span>
      </div>

      {tasks.length === 0 ? (
        <div className="px-5 py-10 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-slate-100 text-slate-400">
            <ClipboardList size={24} />
          </div>

          <h3 className="mt-3 text-base font-semibold text-slate-800">
            No tasks found
          </h3>

          <p className="mt-1 text-sm text-slate-500">
            {totalCount === 0
              ? "There are no active task assignments yet."
              : "Try changing your search or filter settings."}
          </p>

          {canAssign && totalCount === 0 && (
            <button
              onClick={onAssignFirst}
              className="mt-4 inline-flex items-center gap-2 rounded-lg bg-blue-600 px-3.5 py-2 text-sm font-semibold text-white hover:bg-blue-700"
            >
              <Plus size={16} />
              {firstTaskLabel}
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-2 bg-slate-50/60 p-2.5">
          {tasks.map((task) => (
            <TaskCard
              key={task._id}
              task={task}
              perms={perms}
              onOpenDetails={onOpenDetails}
              onUpdateProgress={onUpdateProgress}
              onDeactivate={onDeactivate}
              breakdownSummary={breakdownSummaries[task._id]}
              helpRequests={helpRequestsOf(task)}
              loadPeople={loadPeople}
              onBreakdownChanged={onBreakdownChanged}
              onRequestHelp={onRequestHelp}
            />
          ))}
        </div>
      )}
    </div>
  );
}
