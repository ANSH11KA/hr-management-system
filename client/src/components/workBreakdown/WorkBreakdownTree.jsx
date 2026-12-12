import { useEffect, useMemo, useState } from "react";
import { ListTree, Loader2, Lock, Plus } from "lucide-react";

import { errMsg } from "../../api";
import WorkEntryForm from "./WorkEntryForm";
import WorkEntryRow from "./WorkEntryRow";
import EarlierSteps from "./EarlierSteps";
import { buildTree, summaryLabel, workEntriesApi } from "./workBreakdownUtils";

// The breakdown of a task ({ task: id }) or of a daily report line
// ({ report: id, line: id }) (docs/WORK_BREAKDOWN.md).
//   loadPeople()  - optional: colleagues to pick as helpers
//   helpRequests  - the task's help requests (optional link)
//   earlierSteps  - old one-level steps of a task, shown read-only
//   onChanged()   - after any change (e.g. to refresh counts)
export default function WorkBreakdownTree({ parent, loadPeople, helpRequests = [], earlierSteps = [], onChanged }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [warnings, setWarnings] = useState([]);
  const [adding, setAdding] = useState(false);
  const [people, setPeople] = useState([]);

  const key = parent.task || `${parent.report}:${parent.line}`;

  const [reload, setReload] = useState(0);

  useEffect(() => {
    let alive = true;
    workEntriesApi
      .list(parent)
      .then((result) => {
        if (!alive) return;
        setData(result);
        setError("");
      })
      .catch((err) => alive && setError(errMsg(err)))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, reload]);

  const canAdd = Boolean(data?.access?.canAdd);
  useEffect(() => {
    if (!canAdd || !loadPeople) return;
    let alive = true;
    loadPeople().then((result) => alive && setPeople(result?.members || []));
    return () => {
      alive = false;
    };
  }, [canAdd, loadPeople]);

  const tree = useMemo(() => buildTree(data?.entries), [data]);
  const byId = useMemo(() => new Map((data?.entries || []).map((e) => [String(e._id), e])), [data]);

  const after = async (call) => {
    try {
      const result = await call();
      setWarnings(result?.warnings || []);
      setReload((n) => n + 1);
      onChanged?.();
      return "";
    } catch (err) {
      return errMsg(err);
    }
  };

  // A task's breakdown is also a plan: tick boxes, To do, moving.
  const plan = Boolean(parent.task);

  const ctx = {
    tree,
    summary: data?.summary,
    plan,
    dueDate: data?.dueDate || null,
    canAdd,
    canRemark: Boolean(data?.access?.canRemark),
    readOnly: false,
    fixedDate: data?.fixedDate || null,
    people,
    helpRequests,
    parentWindow: (entry) => (entry.parentEntry ? byId.get(String(entry.parentEntry)) : null),
    onAdd: (fields, above) => after(() => workEntriesApi.create(parent, { ...fields, parentEntry: above?._id || null })),
    onEdit: (entry, fields) => after(() => workEntriesApi.update(entry._id, fields)),
    onDelete: (entry, withChildren) => after(() => workEntriesApi.remove(entry._id, withChildren)),
    onRemark: (entry, remark) => after(() => workEntriesApi.remark(entry._id, remark)),
    onMove: (entry, direction) => after(() => workEntriesApi.move(entry._id, direction)),
  };

  if (loading) {
    return (
      <p className="flex items-center gap-2 px-1 py-2 text-label text-ink-muted">
        <Loader2 size={14} className="animate-spin" /> Loading breakdown...
      </p>
    );
  }

  if (error && !data) {
    return (
      <p role="alert" className="px-1 py-2 text-label font-medium text-error">
        {error}
      </p>
    );
  }

  // Old steps converted to entries show as entries, not here.
  const converted = new Set(data?.convertedSteps || []);
  const remainingSteps = earlierSteps.filter((step) => !converted.has(String(step._id)));
  const fromTask = data?.fromTask;
  const fromTaskTree = fromTask ? buildTree(fromTask.entries) : null;
  const total = summaryLabel(data?.summary?.root, { plan });

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-label font-semibold text-ink-label">
          <ListTree size={14} className="text-accent" />
          Work breakdown{total ? ` · ${total}` : ""}
          {data?.access?.locked && (
            <span className="badge bg-tone-neutral-bg text-tone-neutral-fg" title="The task is completed or the report has been submitted">
              <Lock size={11} /> Read-only
            </span>
          )}
        </p>
        {canAdd && !adding && (
          <button type="button" onClick={() => setAdding(true)} className="btn-primary btn-sm">
            <Plus size={14} /> Add breakdown
          </button>
        )}
      </div>

      {warnings.length > 0 && (
        <div role="status" className="rounded-md bg-tone-warn-bg px-3 py-2 text-label text-tone-warn-fg">
          Saved. {warnings.join(" ")}
        </div>
      )}

      {adding && (
        <WorkEntryForm
          fixedDate={ctx.fixedDate}
          dueDate={ctx.dueDate}
          people={people}
          helpRequests={helpRequests}
          submitLabel="Add breakdown"
          onSubmit={async (fields) => {
            const message = await ctx.onAdd(fields, null);
            if (!message) setAdding(false);
            return message;
          }}
          onCancel={() => setAdding(false)}
        />
      )}

      {tree.root.length > 0 ? (
        <ul className="rounded-md border border-line bg-surface">
          {tree.root.map((entry) => (
            <WorkEntryRow key={entry._id} entry={entry} ctx={ctx} />
          ))}
        </ul>
      ) : (
        !adding && (
          <p className="rounded-md border border-dashed border-control bg-surface px-3 py-2.5 text-label text-ink-muted">
            {canAdd
              ? plan
                ? "No breakdowns yet. Plan what to do first, second and third, then tick each one when it's done."
                : "No breakdowns yet. Add which part of the task you did, with times."
              : "No breakdowns yet."}
          </p>
        )
      )}

      {fromTask && fromTask.entries.length > 0 && (
        <div className="space-y-1">
          <p className="text-label font-semibold text-ink-label">
            From the task "{fromTask.task.title}" on this date · {summaryLabel(fromTask.summary.root)} (read-only)
          </p>
          <ul className="rounded-md border border-line bg-surface">
            {fromTaskTree.root.map((entry) => (
              <WorkEntryRow
                key={entry._id}
                entry={entry}
                ctx={{ ...ctx, tree: fromTaskTree, summary: fromTask.summary, readOnly: true }}
              />
            ))}
          </ul>
        </div>
      )}

      {remainingSteps.length > 0 && <EarlierSteps steps={remainingSteps} />}
    </div>
  );
}
