import { useId, useState } from "react";

import { employeeName, formatMinutes, hasTimes, isDone, minutesBetween, todayIST } from "./workBreakdownUtils";

// Add or edit one entry, inline in the tree.
//   fixedDate     - a daily report's date (the field is then shown, not edited;
//                   such breakdowns are always done)
//   dueDate       - the task's due date (YYYY-MM-DD): a plan after it gets a note
//   people        - employees who can be picked as helpers
//   helpRequests  - the task's help requests (optional link)
//   onSubmit(fields) -> "" on success, or the error message
export default function WorkEntryForm({ initial, fixedDate, dueDate, within, people = [], helpRequests = [], submitLabel, onSubmit, onCancel }) {
  const canPlan = !fixedDate;
  const uid = useId();
  const [form, setForm] = useState(() => ({
    status: canPlan ? (initial ? (isDone(initial) ? "done" : "todo") : "todo") : "done",
    text: initial?.text || "",
    date: fixedDate || initial?.date || within?.date || todayIST(),
    startTime: initial?.startTime || (initial ? "" : within?.startTime) || "",
    endTime: initial?.endTime || (initial ? "" : within?.endTime) || "",
    helped: Boolean(initial?.helped),
    helpers: (initial?.helpers || []).map((h) => String(h._id || h)),
    helpRequest: initial?.helpRequest ? String(initial.helpRequest._id || initial.helpRequest) : "",
    employeeRemark: initial?.employeeRemark || "",
  }));
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const set = (key) => (event) => setForm((f) => ({ ...f, [key]: event.target.value }));
  const minutes = minutesBetween(form.startTime, form.endTime);
  const done = form.status === "done";
  const afterDue = canPlan && !done && dueDate && form.date > dueDate;

  // People to pick from: the list given, plus anyone already picked.
  const pickable = [...people];
  for (const helper of initial?.helpers || []) {
    if (helper?._id && !pickable.some((p) => String(p._id) === String(helper._id))) pickable.push(helper);
  }

  const toggleHelper = (id) =>
    setForm((f) => ({ ...f, helpers: f.helpers.includes(id) ? f.helpers.filter((x) => x !== id) : [...f.helpers, id] }));

  const submit = async (event) => {
    event.preventDefault();
    if (!form.text.trim()) return setError(done ? "Say which part of the task you did." : "Say which part of the task you will do.");
    if (done && (!form.startTime || !form.endTime)) return setError("A done breakdown needs its start and end time.");
    if (Boolean(form.startTime) !== Boolean(form.endTime)) return setError("Give both the start and end time, or neither.");
    if (form.startTime && (minutes === null || minutes <= 0)) return setError("End time must be after the start time.");
    if (done && form.date > todayIST()) return setError("A done breakdown can't be in the future. Change the date, or keep it To do.");
    if (form.helped && form.helpers.length === 0) return setError("Pick who helped, or set Helped to No.");
    setError("");
    setSaving(true);
    const message = await onSubmit({
      ...(canPlan ? { status: form.status } : {}),
      text: form.text.trim(),
      ...(fixedDate ? {} : { date: form.date }),
      startTime: form.startTime || null,
      endTime: form.endTime || null,
      helped: form.helped,
      helpers: form.helped ? form.helpers : [],
      helpRequest: form.helped && form.helpRequest ? form.helpRequest : null,
      employeeRemark: form.employeeRemark.trim(),
    });
    setSaving(false);
    if (message) setError(message);
  };

  return (
    <form onSubmit={submit} className="space-y-2.5 rounded-lg border border-line bg-surface p-3" noValidate>
      {canPlan && (
        <fieldset>
          <legend className="mb-1 text-label font-semibold text-ink-label">Status</legend>
          <div className="flex gap-4 text-ui">
            <label className="flex items-center gap-1.5">
              <input type="radio" name="status" checked={!done} onChange={() => setForm((f) => ({ ...f, status: "todo" }))} />
              To do
            </label>
            <label className="flex items-center gap-1.5">
              <input type="radio" name="status" checked={done} onChange={() => setForm((f) => ({ ...f, status: "done" }))} />
              Done
            </label>
          </div>
        </fieldset>
      )}

      <div>
        <label htmlFor={`${uid}-text`} className="mb-1 block text-label font-semibold text-ink-label">Task breakdown</label>
        <textarea
          id={`${uid}-text`}
          value={form.text}
          onChange={set("text")}
          placeholder={done ? "Which part of the task did you do?" : "Which part of the task will you do?"}
          aria-label="Task breakdown"
          maxLength={500}
          rows={2}
          autoFocus
          className="w-full rounded-md border border-control px-[9px] py-1.5 text-ui"
        />
      </div>

      <div className="flex flex-wrap items-end gap-2.5">
        <div>
          <label htmlFor={`${uid}-date`} className="mb-1 block text-label font-semibold text-ink-label">Date</label>
          {fixedDate ? (
            <p className="flex h-8 items-center text-ui text-ink-muted">{fixedDate} (report date)</p>
          ) : (
            <input id={`${uid}-date`} type="date" value={form.date} max={done ? todayIST() : undefined} onChange={set("date")} className="w-[150px]" />
          )}
        </div>
        <div>
          <label htmlFor={`${uid}-start`} className="mb-1 block text-label font-semibold text-ink-label">Start{done ? "" : " (optional)"}</label>
          <input id={`${uid}-start`} type="time" value={form.startTime} onChange={set("startTime")} className="w-[120px]" />
        </div>
        <div>
          <label htmlFor={`${uid}-end`} className="mb-1 block text-label font-semibold text-ink-label">End{done ? "" : " (optional)"}</label>
          <input id={`${uid}-end`} type="time" value={form.endTime} onChange={set("endTime")} className="w-[120px]" />
        </div>
        <p className="flex h-8 items-center text-label text-ink-muted">
          {minutes > 0 ? `Duration ${formatMinutes(minutes)}` : ""}
        </p>
      </div>

      {within && hasTimes(within) && (
        <p className="text-label text-ink-muted">
          With times, it must fit within the breakdown above: {within.startTime}–{within.endTime}.
        </p>
      )}

      {afterDue && (
        <p role="status" className="text-label font-medium text-tone-warn-fg">
          This date is after the task's due date ({dueDate}). You can still save it.
        </p>
      )}

      <fieldset>
        <legend className="mb-1 text-label font-semibold text-ink-label">Did anyone help?</legend>
        <div className="flex gap-4 text-ui">
          <label className="flex items-center gap-1.5">
            <input type="radio" name="helped" checked={!form.helped} onChange={() => setForm((f) => ({ ...f, helped: false }))} />
            No
          </label>
          <label className="flex items-center gap-1.5">
            <input type="radio" name="helped" checked={form.helped} onChange={() => setForm((f) => ({ ...f, helped: true }))} />
            Yes
          </label>
        </div>
      </fieldset>

      {form.helped && (
        <div className="space-y-2">
          <div>
            <p className="mb-1 text-label font-semibold text-ink-label">Who helped</p>
            {pickable.length === 0 ? (
              <p className="text-label text-ink-muted">No colleagues to pick from.</p>
            ) : (
              <div className="flex max-h-32 flex-wrap gap-1.5 overflow-y-auto">
                {pickable.map((person) => {
                  const pid = String(person._id);
                  const on = form.helpers.includes(pid);
                  return (
                    <button
                      key={pid}
                      type="button"
                      aria-pressed={on}
                      onClick={() => toggleHelper(pid)}
                      className={`h-7 rounded-chip border px-3 text-label font-semibold ${
                        on ? "border-accent bg-accent-soft text-accent" : "border-control bg-surface text-ink-label"
                      }`}
                    >
                      {employeeName(person)}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {helpRequests.length > 0 && (
            <div>
              <label className="mb-1 block text-label font-semibold text-ink-label">Help request (optional)</label>
              <select value={form.helpRequest} onChange={set("helpRequest")} className="w-full max-w-[480px]">
                <option value="">None</option>
                {helpRequests.map((request) => (
                  <option key={request._id} value={request._id}>
                    {employeeName(request.helper)} · {request.status}
                    {request.reason ? ` · ${request.reason.slice(0, 60)}` : ""}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      )}

      <div>
        <label className="mb-1 block text-label font-semibold text-ink-label">Employee remark (optional)</label>
        <textarea
          value={form.employeeRemark}
          onChange={set("employeeRemark")}
          maxLength={1000}
          rows={2}
          className="w-full rounded-md border border-control px-[9px] py-1.5 text-ui"
        />
      </div>

      {error && (
        <p role="alert" className="text-label font-medium text-error">
          {error}
        </p>
      )}

      <div className="flex gap-2">
        <button type="submit" disabled={saving} className="btn-primary btn-sm">
          {saving ? "Saving..." : submitLabel || "Save"}
        </button>
        <button type="button" onClick={onCancel} className="btn-secondary btn-sm">
          Cancel
        </button>
      </div>
    </form>
  );
}
