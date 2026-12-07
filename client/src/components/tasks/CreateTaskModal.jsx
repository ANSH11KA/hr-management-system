import { useState } from "react";
import { X, Loader2, CircleAlert } from "lucide-react";

import { PRIORITIES, getEmployeeName, istDate } from "./taskUtils";

// assignedTo "self": the user's own task (needs an employee profile).
const emptyForm = (selfAssign) => ({
  title: "",
  description: "",
  assignedTo: selfAssign ? "self" : "",
  startDate: istDate(),
  dueDate: "",
  priority: "Medium",
});

const labelClass = "mb-1.5 block text-sm font-semibold text-slate-700";

export default function CreateTaskModal({
  selfAssign = false,
  canSelfAssign = false,
  employees,
  submitting,
  onClose,
  onSubmit,
}) {
  const [form, setForm] = useState(() => emptyForm(selfAssign));
  const [error, setError] = useState("");

  const setField = (field) => (e) =>
    setForm((prev) => ({ ...prev, [field]: e.target.value }));

  const handleSubmit = async (e) => {
    e.preventDefault();

    if (!form.title.trim()) return setError("Please enter a task title.");
    if (!selfAssign && !form.assignedTo)
      return setError("Please select an employee.");
    if (!form.dueDate) return setError("Please select a due date.");
    if (form.startDate && form.startDate > form.dueDate) return setError("The start date can't be after the due date.");

    setError("");

    const message = await onSubmit({
      title: form.title.trim(),
      description: form.description.trim(),
      // For employees the server assigns the task to the logged-in employee.
      ...(selfAssign || form.assignedTo === "self" ? {} : { assignedTo: form.assignedTo }),
      startDate: form.startDate,
      dueDate: form.dueDate,
      priority: form.priority,
    });

    if (message) {
      setError(message);
    } else {
      onClose();
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-950/50 p-4 backdrop-blur-sm">
      <div className="my-auto w-full max-w-xl overflow-hidden rounded-2xl bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-100 p-5">
          <div>
            <h2 className="text-lg font-bold text-slate-800">
              {selfAssign ? "Create New Task" : "Assign New Task"}
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              {selfAssign
                ? "Add a task for yourself, then break it into steps."
                : "Create an assignment for an employee."}
            </p>
          </div>

          <button
            onClick={onClose}
            className="rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X size={20} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-5">
          {error && (
            <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
              <CircleAlert size={18} className="mt-0.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div>
            <label className={labelClass}>Task Title *</label>
            <input
              type="text"
              maxLength={150}
              required
              value={form.title}
              onChange={setField("title")}
              placeholder="Enter task title"
              className="w-full rounded-xl border border-slate-200 px-4 py-3 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
            />
          </div>

          <div>
            <label className={labelClass}>Description</label>
            <textarea
              rows={3}
              maxLength={2000}
              value={form.description}
              onChange={setField("description")}
              placeholder="Describe the task..."
              className="w-full resize-none rounded-xl border border-slate-200 px-4 py-3 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
            />
          </div>

          {selfAssign ? (
            <div className="rounded-xl border border-blue-100 bg-blue-50 px-4 py-3 text-sm text-blue-700">
              This task will be assigned to you.
            </div>
          ) : (
          <div>
            <label className={labelClass}>Assign To *</label>
            <select
              required
              value={form.assignedTo}
              onChange={setField("assignedTo")}
              className="w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm outline-none focus:border-blue-500"
            >
              <option value="">Select Employee</option>
              {canSelfAssign && <option value="self">Myself</option>}

              {employees.map((employee) => (
                <option key={employee._id} value={employee._id}>
                  {getEmployeeName(employee)}
                  {employee.employeeId ? ` (${employee.employeeId})` : ""}
                </option>
              ))}
            </select>

            {employees.length === 0 && (
              <p className="mt-1 text-xs text-amber-600">
                No employees available. Check your employee API response.
              </p>
            )}
          </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label className={labelClass}>Start Date</label>
              <input
                type="date"
                value={form.startDate}
                onChange={setField("startDate")}
                className="w-full rounded-xl border border-slate-200 px-4 py-3 text-sm outline-none focus:border-blue-500"
              />
            </div>

            <div>
              <label className={labelClass}>Due Date *</label>
              <input
                type="date"
                required
                min={form.startDate || undefined}
                value={form.dueDate}
                onChange={setField("dueDate")}
                className="w-full rounded-xl border border-slate-200 px-4 py-3 text-sm outline-none focus:border-blue-500"
              />
            </div>

            <div>
              <label className={labelClass}>Priority *</label>
              <select
                value={form.priority}
                onChange={setField("priority")}
                className="w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm outline-none focus:border-blue-500"
              >
                {PRIORITIES.map((priority) => (
                  <option key={priority} value={priority}>
                    {priority}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex flex-col-reverse gap-3 border-t border-slate-100 pt-4 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-200 px-5 py-2.5 text-sm font-semibold text-slate-600 hover:bg-slate-50"
            >
              Cancel
            </button>

            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
            >
              {submitting && <Loader2 size={16} className="animate-spin" />}
              {selfAssign ? "Create Task" : "Assign Task"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
