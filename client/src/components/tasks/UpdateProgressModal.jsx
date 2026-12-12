import { useEffect, useRef, useState } from "react";
import { X, Loader2, CircleAlert, ListTodo } from "lucide-react";

import { statusChoices } from "./taskAccess";
import { openPlans } from "../workBreakdown/workBreakdownUtils";

// The breakdowns still To do when the task is completed (they don't block
// completing it); [] when there are none or they can't be read (then
// nothing stands in the way).
const stillToDo = async (taskId) => {
  try {
    return await openPlans(taskId);
  } catch {
    return [];
  }
};

const MAX_LISTED = 10;

const labelClass = "mb-1.5 block text-sm font-semibold text-slate-700";

export default function UpdateProgressModal({
  task,
  submitting,
  onClose,
  onSubmit,
}) {
  const [form, setForm] = useState({
    status: task.status || "Pending",
    progress: task.progress ?? 0,
    employeeRemarks: task.employeeRemarks || "",
  });
  const [error, setError] = useState("");
  // Breakdowns still To do, shown in the window for "Complete anyway?"
  // (instead of a browser popup); null when not asking.
  const [toDo, setToDo] = useState(null);
  const confirmRef = useRef(null);

  useEffect(() => {
    if (toDo) confirmRef.current?.focus();
  }, [toDo]);

  const handleStatusChange = (status) => {
    setToDo(null);
    setForm((prev) => ({
      ...prev,
      status,
      progress: status === "Completed" ? 100 : prev.progress,
    }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();

    const progress = Number(form.progress);

    if (progress < 0 || progress > 100) {
      return setError("Progress must be between 0 and 100.");
    }

    if (form.status === "Completed" && progress !== 100) {
      return setError("Completed tasks must have 100% progress.");
    }

    setError("");

    if (form.status === "Completed" && task.status !== "Completed") {
      const open = await stillToDo(task._id);
      if (open.length) return setToDo(open);
    }

    return save(progress);
  };

  const save = async (progress = Number(form.progress)) => {
    setToDo(null);
    const message = await onSubmit(task._id, {
      status: form.status,
      progress,
      employeeRemarks: form.employeeRemarks.trim(),
    });

    if (message) {
      setError(message);
    } else {
      onClose();
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-950/50 p-4 backdrop-blur-sm">
      <div className="my-auto w-full max-w-lg overflow-hidden rounded-2xl bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-100 p-5">
          <div>
            <h2 className="text-lg font-bold text-slate-800">
              Update Task Progress
            </h2>
            <p className="mt-1 text-sm text-slate-500">{task.title}</p>
          </div>

          <button
            onClick={onClose}
            className="rounded-lg p-2 text-slate-400 hover:bg-slate-100"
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
            <label className={labelClass}>Task Status</label>
            <select
              value={form.status}
              onChange={(e) => handleStatusChange(e.target.value)}
              className="w-full rounded-xl border border-slate-200 px-4 py-3 text-sm outline-none focus:border-blue-500"
            >
              {statusChoices(task.status || "Pending").map((status) => (
                <option key={status} value={status}>
                  {status}
                </option>
              ))}
            </select>
            <p className="mt-1 text-xs text-slate-500">
              Only the next allowed statuses are listed. A completed task can be reopened only by whoever assigned it.
            </p>
          </div>

          <div>
            <div className="mb-2 flex items-center justify-between">
              <label className="text-sm font-semibold text-slate-700">
                Completion Progress
              </label>
              <span className="text-sm font-bold text-blue-600">
                {form.progress}%
              </span>
            </div>

            <input
              type="range"
              min="0"
              max="100"
              step="5"
              disabled={form.status === "Completed"}
              value={form.progress}
              onChange={(e) =>
                setForm((prev) => ({
                  ...prev,
                  progress: Number(e.target.value),
                }))
              }
              className="w-full accent-blue-600"
            />

            <div className="flex justify-between text-xs text-slate-400">
              <span>0%</span>
              <span>25%</span>
              <span>50%</span>
              <span>75%</span>
              <span>100%</span>
            </div>
          </div>

          <div>
            <label className={labelClass}>Remarks</label>
            <textarea
              rows={3}
              maxLength={1000}
              value={form.employeeRemarks}
              onChange={(e) =>
                setForm((prev) => ({ ...prev, employeeRemarks: e.target.value }))
              }
              placeholder="Add an update about your work..."
              className="w-full resize-none rounded-xl border border-slate-200 px-4 py-3 text-sm outline-none focus:border-blue-500"
            />
          </div>

          {toDo ? (
            <div role="alertdialog" aria-labelledby="still-to-do-title" aria-describedby="still-to-do-list" className="space-y-3 rounded-xl border border-amber-200 bg-amber-50 p-4">
              <p id="still-to-do-title" className="flex items-center gap-2 text-sm font-semibold text-amber-900">
                <ListTodo size={16} aria-hidden="true" />
                {toDo.length} {toDo.length === 1 ? "breakdown is" : "breakdowns are"} still To do
              </p>
              <ul id="still-to-do-list" className="max-h-40 list-disc space-y-1 overflow-y-auto pl-5 text-sm text-amber-900">
                {toDo.slice(0, MAX_LISTED).map((entry) => (
                  <li key={entry._id || entry.text} className="break-words">{entry.text}</li>
                ))}
                {toDo.length > MAX_LISTED && <li>and {toDo.length - MAX_LISTED} more</li>}
              </ul>
              <p className="text-sm text-amber-900">Complete the task anyway? They stay To do.</p>
              <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
                <button type="button" onClick={() => setToDo(null)} className="rounded-xl border border-slate-200 bg-white px-5 py-2.5 text-sm font-semibold text-slate-600 hover:bg-slate-50">
                  Go back
                </button>
                <button ref={confirmRef} type="button" disabled={submitting} onClick={() => save()} className="inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60">
                  {submitting && <Loader2 size={16} className="animate-spin" />}
                  Complete anyway
                </button>
              </div>
            </div>
          ) : (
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
              Save Progress
            </button>
          </div>
          )}
        </form>
      </div>
    </div>
  );
}
