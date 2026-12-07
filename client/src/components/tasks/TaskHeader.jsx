import { ClipboardList, Plus, RefreshCw } from "lucide-react";

export default function TaskHeader({
  scope,
  canCreate,
  createLabel = "Assign Task",
  refreshing,
  onRefresh,
  onAssign,
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <div className="flex min-w-0 items-center gap-2.5">
        <div className="rounded-lg bg-blue-100 p-2 text-blue-700">
          <ClipboardList size={20} />
        </div>

        <div className="min-w-0">
          <h1 className="text-xl font-bold leading-tight text-slate-800">
            {scope === "org" ? "Task Management" : scope === "team" ? "Team Tasks" : "My Tasks"}
          </h1>

          <p className="truncate text-xs text-slate-500">
            {scope === "org"
              ? "Manage and assign tasks across your organization."
              : scope === "team"
              ? "Assign and monitor tasks for your team."
              : "Create tasks, plan your work and update your progress."}
          </p>
        </div>
      </div>

      <div className="flex shrink-0 gap-2">
        <button
          onClick={onRefresh}
          disabled={refreshing}
          title="Refresh"
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
        >
          <RefreshCw size={15} className={refreshing ? "animate-spin" : ""} />
          <span className="hidden sm:inline">Refresh</span>
        </button>

        {canCreate && (
          <button
            onClick={onAssign}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-2 text-sm font-semibold text-white hover:bg-blue-700"
          >
            <Plus size={16} />
            {createLabel}
          </button>
        )}
      </div>
    </div>
  );
}
