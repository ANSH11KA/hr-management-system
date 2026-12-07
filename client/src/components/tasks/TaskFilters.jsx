import { AlertTriangle, Search, X } from "lucide-react";

import { PRIORITIES, STATUSES, getEmployeeName } from "./taskUtils";
import { EMPTY_FILTERS } from "./taskAccess";

const selectClass =
  "rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-sm text-slate-700 outline-none focus:border-blue-500 sm:w-40";

// Views the server understands (?view=); "all" is everything in scope.
const VIEWS = [
  { value: "all", label: "All" },
  { value: "mine", label: "Assigned to me" },
  { value: "helping", label: "Helping on" },
  { value: "assigned", label: "Assigned by me" },
];

export default function TaskFilters({ search, onSearchChange, filters, onFiltersChange, employees = [], showEmployeeFilter = false }) {
  const set = (field) => (value) => onFiltersChange({ ...filters, [field]: value });

  const hasFilters =
    search !== "" ||
    filters.status !== "All" ||
    filters.priority !== "All" ||
    filters.view !== "all" ||
    filters.overdue ||
    filters.employee !== "";

  const clearAll = () => {
    onSearchChange("");
    onFiltersChange(EMPTY_FILTERS);
  };

  return (
    <div className="space-y-2 rounded-xl border border-slate-200 bg-white p-2 shadow-sm">
      <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Task views">
        {VIEWS.map((view) => (
          <button
            key={view.value}
            type="button"
            role="tab"
            aria-selected={filters.view === view.value}
            onClick={() => set("view")(view.value)}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
              filters.view === view.value ? "bg-blue-600 text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"
            }`}
          >
            {view.label}
          </button>
        ))}

        <button
          type="button"
          aria-pressed={filters.overdue}
          onClick={() => onFiltersChange({ ...filters, overdue: !filters.overdue, status: filters.status === "Completed" ? "All" : filters.status })}
          className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold ${
            filters.overdue ? "bg-red-600 text-white" : "bg-red-50 text-red-700 hover:bg-red-100"
          }`}
        >
          <AlertTriangle size={12} />
          Overdue
        </button>
      </div>

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            placeholder="Search the tasks shown..."
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            className="w-full rounded-lg border border-slate-200 py-2 pl-9 pr-3 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
          />
        </div>

        <div className="flex flex-wrap gap-2">
          {showEmployeeFilter && (
            <select aria-label="Employee" value={filters.employee} onChange={(e) => set("employee")(e.target.value)} className={`${selectClass} flex-1`}>
              <option value="">All employees</option>
              {employees.map((employee) => (
                <option key={employee._id} value={employee._id}>
                  {getEmployeeName(employee)}
                  {employee.employeeId ? ` (${employee.employeeId})` : ""}
                </option>
              ))}
            </select>
          )}

          <select
            aria-label="Status"
            value={filters.status}
            onChange={(e) => set("status")(e.target.value)}
            className={`${selectClass} flex-1`}
          >
            <option value="All">All statuses</option>
            {STATUSES.filter((status) => !(filters.overdue && status === "Completed")).map((status) => (
              <option key={status} value={status}>
                {status}
              </option>
            ))}
          </select>

          <select aria-label="Priority" value={filters.priority} onChange={(e) => set("priority")(e.target.value)} className={`${selectClass} flex-1`}>
            <option value="All">All priorities</option>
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
    </div>
  );
}
