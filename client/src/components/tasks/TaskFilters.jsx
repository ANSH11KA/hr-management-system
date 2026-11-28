import { Search, X } from "lucide-react";

import { PRIORITIES, STATUSES } from "./taskUtils";

const selectClass =
  "rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-sm text-slate-700 outline-none focus:border-blue-500 sm:w-40";

export default function TaskFilters({
  search,
  onSearchChange,
  statusFilter,
  onStatusChange,
  priorityFilter,
  onPriorityChange,
}) {
  const hasFilters =
    search !== "" || statusFilter !== "All" || priorityFilter !== "All";

  const clearAll = () => {
    onSearchChange("");
    onStatusChange("All");
    onPriorityChange("All");
  };

  return (
    <div className="flex flex-col gap-2 rounded-xl border border-slate-200 bg-white p-2 shadow-sm sm:flex-row sm:items-center">
      <div className="relative flex-1">
        <Search
          size={16}
          className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
        />

        <input
          type="text"
          placeholder="Search tasks or employees..."
          value={search}
          onChange={(e) => onSearchChange(e.target.value)}
          className="w-full rounded-lg border border-slate-200 py-2 pl-9 pr-3 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
        />
      </div>

      <div className="flex gap-2">
        <select
          value={statusFilter}
          onChange={(e) => onStatusChange(e.target.value)}
          className={`${selectClass} flex-1`}
        >
          <option value="All">All Statuses</option>
          {STATUSES.map((status) => (
            <option key={status} value={status}>
              {status}
            </option>
          ))}
        </select>

        <select
          value={priorityFilter}
          onChange={(e) => onPriorityChange(e.target.value)}
          className={`${selectClass} flex-1`}
        >
          <option value="All">All Priorities</option>
          {PRIORITIES.map((priority) => (
            <option key={priority} value={priority}>
              {priority}
            </option>
          ))}
        </select>

        {hasFilters && (
          <button
            onClick={clearAll}
            title="Clear filters"
            aria-label="Clear filters"
            className="inline-flex items-center justify-center rounded-lg border border-slate-200 px-2.5 text-slate-500 hover:bg-slate-50 hover:text-slate-700"
          >
            <X size={16} />
          </button>
        )}
      </div>
    </div>
  );
}
