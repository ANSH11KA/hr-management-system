import { useState } from "react";
import { ArrowDown, ArrowUp, ChevronRight, MessageSquare, Pencil, Plus, Trash2, Users } from "lucide-react";

import WorkEntryForm from "./WorkEntryForm";
import { employeeName, formatDay, formatMinutes, formatStamp, hasTimes, isDone, summaryLabel, todayIST } from "./workBreakdownUtils";

const MAX_DEPTH = 5;

// One entry. The arrow shows its details and the entries under it.
//   ctx: { tree, summary, plan, canAdd, canRemark, readOnly, fixedDate,
//          dueDate, people, helpRequests, onAdd, onEdit, onDelete, onRemark,
//          onMove }
// plan (a task's breakdown): a tick box for To do / Done, and moving
// breakdowns without a time up and down.
export default function WorkEntryRow({ entry, ctx }) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState(null); // "add" | "edit" | "remark" | "done"
  const [doneForm, setDoneForm] = useState(null);
  const [remark, setRemark] = useState(entry.managerRemark || "");
  const [error, setError] = useState("");

  const id = String(entry._id);
  const kids = ctx.tree.children.get(id) || [];
  const totals = ctx.summary?.byEntry?.[id];
  const canChange = !ctx.readOnly && ctx.canAdd && entry.mine;
  const canAddBelow = !ctx.readOnly && ctx.canAdd && (entry.depth || 1) < MAX_DEPTH;
  const canRemark = !ctx.readOnly && ctx.canRemark && !entry.mine;
  const done = isDone(entry);
  const timed = hasTimes(entry);

  // Untimed siblings on the same date, in order: who it can swap with.
  const siblings = (entry.parentEntry ? ctx.tree.children.get(String(entry.parentEntry)) : ctx.tree.root) || [];
  const group = timed ? [] : siblings.filter((other) => !hasTimes(other) && other.date === entry.date);
  const at = group.findIndex((other) => String(other._id) === id);
  const canMove = ctx.plan && canChange && !timed && group.length > 1;

  // Ticking: Done straight away when it has times on a day not in the
  // future; otherwise ask for them first. Unticking: back to To do.
  const tick = async () => {
    setError("");
    if (done) {
      const message = await ctx.onEdit(entry, { status: "todo" });
      if (message) {
        setError(message);
        setOpen(true);
      }
      return;
    }
    if (timed && entry.date <= todayIST()) {
      const message = await ctx.onEdit(entry, { status: "done" });
      if (!message) return;
      setError(message);
    }
    setDoneForm({ date: entry.date <= todayIST() ? entry.date : todayIST(), startTime: entry.startTime || "", endTime: entry.endTime || "" });
    setMode("done");
    setOpen(true);
  };

  const saveDone = async (event) => {
    event.preventDefault();
    setError("");
    if (!doneForm.startTime || !doneForm.endTime) return setError("A done breakdown needs its start and end time.");
    const message = await ctx.onEdit(entry, { status: "done", ...doneForm });
    if (message) setError(message);
    else setMode(null);
  };

  const move = async (direction) => {
    setError("");
    const message = await ctx.onMove(entry, direction);
    if (message) setError(message);
  };

  const helpers = (entry.helpers || []).map(employeeName).filter(Boolean);
  const request = entry.helpRequest;

  const finish = (message) => {
    if (!message) setMode(null);
    return message;
  };

  const remove = async () => {
    setError("");
    const below = totals?.allCount || 0;
    const question = below
      ? `Delete this breakdown and the ${below} ${below === 1 ? "breakdown" : "breakdowns"} under it?`
      : "Delete this breakdown?";
    if (!window.confirm(question)) return;
    const message = await ctx.onDelete(entry, below > 0);
    if (message) setError(message);
  };

  const saveRemark = async (event) => {
    event.preventDefault();
    setError("");
    const message = await ctx.onRemark(entry, remark);
    if (message) setError(message);
    else setMode(null);
  };

  return (
    <li className="border-b border-divider-row last:border-b-0">
      <div className="flex items-start gap-2 px-2 py-[7px] hover:bg-surface-subtle">
        {ctx.plan && (
          <input
            type="checkbox"
            checked={done}
            disabled={!canChange}
            onChange={tick}
            aria-label={done ? `Done: ${entry.text}. Untick to set it back to To do` : `To do: ${entry.text}. Tick when done`}
            title={canChange ? (done ? "Done. Untick to set it back to To do." : "To do. Tick when done.") : done ? "Done" : "To do"}
            className="mt-1.5 h-4 w-4 shrink-0"
          />
        )}
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-label={open ? "Hide details and the breakdowns under it" : "Show details and the breakdowns under it"}
          className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-ink-muted hover:bg-surface hover:text-ink"
        >
          <ChevronRight size={16} className={`transition-transform ${open ? "rotate-90" : ""}`} />
        </button>

        <button type="button" onClick={() => setOpen((v) => !v)} className="min-w-0 flex-1 text-left">
          <span className={`block text-ui font-medium [overflow-wrap:anywhere] ${ctx.plan && done ? "text-ink-muted" : "text-ink"}`}>{entry.text}</span>
          <span className="block text-label text-ink-muted">
            {ctx.plan && !done && <span className="font-semibold text-accent">To do · </span>}
            {formatDay(entry.date)}
            {timed ? ` · ${entry.startTime}–${entry.endTime} · ${formatMinutes(entry.minutes)}` : " · no time set"}
            {entry.createdBy?.name && ` · ${entry.createdBy.name}`}
          </span>
        </button>

        <span className="flex shrink-0 flex-wrap items-center justify-end gap-1">
          {entry.helped && (
            <span className="badge badge-info" title={helpers.length ? `Helped by ${helpers.join(", ")}` : "Helped"}>
              <Users size={12} /> Help
            </span>
          )}
          {entry.managerRemark && (
            <span className="badge bg-tone-ok-bg text-tone-ok-fg" title="Manager remark">
              <MessageSquare size={12} /> Remark
            </span>
          )}
          {kids.length > 0 && <span className="badge bg-tone-neutral-bg text-tone-neutral-fg">{summaryLabel(totals, { plan: ctx.plan })}</span>}
        </span>
      </div>

      {open && (
        <div className="ml-8 space-y-2 pb-2 pr-2">
          <dl className="grid grid-cols-1 gap-x-4 gap-y-1 rounded-md bg-surface-subtle px-3 py-2 text-label sm:grid-cols-[max-content_1fr]">
            {ctx.plan && (
              <>
                <dt className="font-semibold text-ink-label">Status</dt>
                <dd className="text-ink">
                  {done ? "Done" : "To do"}
                  {done && entry.doneBy?.name && entry.doneAt && (
                    <span className="text-ink-muted"> · ticked by {entry.doneBy.name}, {formatStamp(entry.doneAt)}</span>
                  )}
                  {!done && ctx.dueDate && entry.date > ctx.dueDate && (
                    <span className="font-medium text-tone-warn-fg"> · after the task's due date ({ctx.dueDate})</span>
                  )}
                </dd>
              </>
            )}

            <dt className="font-semibold text-ink-label">When</dt>
            <dd className="text-ink">
              {formatDay(entry.date)}
              {timed ? `, ${entry.startTime}–${entry.endTime} (${formatMinutes(entry.minutes)})` : ", no time set"}
            </dd>

            <dt className="font-semibold text-ink-label">Added by</dt>
            <dd className="text-ink">
              {entry.createdBy?.name || "Unknown"}
              {entry.createdAt && `, ${formatStamp(entry.createdAt)}`}
              {entry.updatedBy?.name && entry.updatedAt && entry.updatedAt !== entry.createdAt && (
                <span className="text-ink-muted"> · changed by {entry.updatedBy.name}, {formatStamp(entry.updatedAt)}</span>
              )}
            </dd>

            <dt className="font-semibold text-ink-label">Help</dt>
            <dd className="text-ink">
              {entry.helped ? (helpers.length ? `Yes: ${helpers.join(", ")}` : "Yes") : "No help taken"}
              {request && (
                <span className="text-ink-muted">
                  {" "}
                  · request to {employeeName(request.helper)} ({request.status}){request.reason ? `: ${request.reason}` : ""}
                </span>
              )}
            </dd>

            <dt className="font-semibold text-ink-label">Employee remark</dt>
            <dd className="whitespace-pre-wrap text-ink [overflow-wrap:anywhere]">{entry.employeeRemark || <span className="text-ink-muted">None</span>}</dd>

            <dt className="font-semibold text-ink-label">Manager remark</dt>
            <dd className="whitespace-pre-wrap text-ink [overflow-wrap:anywhere]">
              {entry.managerRemark ? (
                <>
                  {entry.managerRemark}
                  <span className="text-ink-muted">
                    {" "}
                    · {entry.managerRemarkBy?.name || "Manager"}
                    {entry.managerRemarkAt && `, ${formatStamp(entry.managerRemarkAt)}`}
                  </span>
                </>
              ) : (
                <span className="text-ink-muted">None</span>
              )}
            </dd>
          </dl>

          {(canAddBelow || canChange || canRemark) && !mode && (
            <div className="flex flex-wrap gap-1.5">
              {canMove && (
                <>
                  <button type="button" onClick={() => move("up")} disabled={at <= 0} className="btn-secondary btn-sm" aria-label={`Move "${entry.text}" up`}>
                    <ArrowUp size={14} /> Move up
                  </button>
                  <button type="button" onClick={() => move("down")} disabled={at >= group.length - 1} className="btn-secondary btn-sm" aria-label={`Move "${entry.text}" down`}>
                    <ArrowDown size={14} /> Move down
                  </button>
                </>
              )}
              {canAddBelow && (
                <button type="button" onClick={() => setMode("add")} className="btn-secondary btn-sm">
                  <Plus size={14} /> Add breakdown
                </button>
              )}
              {canChange && (
                <button type="button" onClick={() => setMode("edit")} className="btn-secondary btn-sm">
                  <Pencil size={14} /> Edit
                </button>
              )}
              {canChange && (
                <button type="button" onClick={remove} className="btn-secondary btn-sm text-error">
                  <Trash2 size={14} /> Delete
                </button>
              )}
              {canRemark && (
                <button type="button" onClick={() => setMode("remark")} className="btn-secondary btn-sm">
                  <MessageSquare size={14} /> {entry.managerRemark ? "Edit manager remark" : "Add manager remark"}
                </button>
              )}
            </div>
          )}

          {error && (
            <p role="alert" className="text-label font-medium text-error">
              {error}
            </p>
          )}

          {mode === "done" && doneForm && (
            <form onSubmit={saveDone} className="space-y-2 rounded-lg border border-line bg-surface p-3" noValidate>
              <p className="text-label font-semibold text-ink-label">When was it done?</p>
              <div className="flex flex-wrap items-end gap-2.5">
                <div>
                  <label className="mb-1 block text-label font-semibold text-ink-label" htmlFor={`done-date-${id}`}>Date</label>
                  <input id={`done-date-${id}`} type="date" value={doneForm.date} max={todayIST()} onChange={(e) => setDoneForm((f) => ({ ...f, date: e.target.value }))} className="w-[150px]" />
                </div>
                <div>
                  <label className="mb-1 block text-label font-semibold text-ink-label" htmlFor={`done-start-${id}`}>Start</label>
                  <input id={`done-start-${id}`} type="time" value={doneForm.startTime} onChange={(e) => setDoneForm((f) => ({ ...f, startTime: e.target.value }))} className="w-[120px]" />
                </div>
                <div>
                  <label className="mb-1 block text-label font-semibold text-ink-label" htmlFor={`done-end-${id}`}>End</label>
                  <input id={`done-end-${id}`} type="time" value={doneForm.endTime} onChange={(e) => setDoneForm((f) => ({ ...f, endTime: e.target.value }))} className="w-[120px]" />
                </div>
              </div>
              <div className="flex gap-2">
                <button type="submit" className="btn-primary btn-sm">Mark done</button>
                <button type="button" onClick={() => setMode(null)} className="btn-secondary btn-sm">Cancel</button>
              </div>
            </form>
          )}

          {mode === "edit" && (
            <WorkEntryForm
              initial={entry}
              fixedDate={ctx.fixedDate}
              dueDate={ctx.dueDate}
              within={ctx.parentWindow?.(entry)}
              people={ctx.people}
              helpRequests={ctx.helpRequests}
              submitLabel="Save breakdown"
              onSubmit={async (fields) => finish(await ctx.onEdit(entry, fields))}
              onCancel={() => setMode(null)}
            />
          )}

          {mode === "add" && (
            <WorkEntryForm
              fixedDate={ctx.fixedDate}
              dueDate={ctx.dueDate}
              within={entry}
              people={ctx.people}
              helpRequests={ctx.helpRequests}
              submitLabel="Add breakdown"
              onSubmit={async (fields) => finish(await ctx.onAdd(fields, entry))}
              onCancel={() => setMode(null)}
            />
          )}

          {mode === "remark" && (
            <form onSubmit={saveRemark} className="space-y-2 rounded-lg border border-line bg-surface p-3">
              <label className="block text-label font-semibold text-ink-label" htmlFor={`remark-${id}`}>
                Manager remark
              </label>
              <textarea
                id={`remark-${id}`}
                value={remark}
                onChange={(event) => setRemark(event.target.value)}
                maxLength={1000}
                rows={2}
                autoFocus
                className="w-full rounded-md border border-control px-[9px] py-1.5 text-ui"
              />
              <div className="flex gap-2">
                <button type="submit" className="btn-primary btn-sm">
                  Save remark
                </button>
                <button type="button" onClick={() => setMode(null)} className="btn-secondary btn-sm">
                  Cancel
                </button>
              </div>
            </form>
          )}

          {kids.length > 0 && (
            <ul className="rounded-md border border-line bg-surface">
              {kids.map((child) => (
                <WorkEntryRow key={child._id} entry={child} ctx={ctx} />
              ))}
            </ul>
          )}
        </div>
      )}
    </li>
  );
}
