import { useCallback, useEffect, useState } from "react";
import { History, Pencil, Plus, Trophy, Undo2 } from "lucide-react";

import { errMsg } from "../api";
import { AWARD_TYPES, celebrationsApi } from "../components/celebrations/celebrationUtils";
import { AwardFormDialog, HistoryDialog, WithdrawDialog } from "../components/celebrations/AwardDialogs";

// Awards (award.manage): give, change and withdraw Employee of the Week,
// Month and Year. Everyone sees the current ones on the dashboard.
const thisYear = () => Number(new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric" }).format(new Date()));

export default function Awards() {
  const [year, setYear] = useState(thisYear);
  const [type, setType] = useState("");
  const [status, setStatus] = useState("active");
  const [state, setState] = useState({ loading: true, error: "", awards: [] });
  const [reload, setReload] = useState(0);
  const [dialog, setDialog] = useState(null); // { kind: "give" | "edit" | "withdraw" | "history", award }
  const [message, setMessage] = useState("");

  useEffect(() => {
    let alive = true;
    celebrationsApi
      .manage({ year, ...(type ? { type } : {}), ...(status ? { status } : {}) })
      .then((data) => alive && setState({ loading: false, error: "", awards: data.awards || [] }))
      .catch((err) => alive && setState({ loading: false, error: errMsg(err), awards: [] }));
    return () => {
      alive = false;
    };
  }, [year, type, status, reload]);

  const close = useCallback(() => setDialog(null), []);
  const saved = useCallback((text) => {
    setDialog(null);
    setMessage(text);
    setState((s) => ({ ...s, loading: true }));
    setReload((n) => n + 1);
  }, []);

  const years = [thisYear() + 1, thisYear(), thisYear() - 1, thisYear() - 2, thisYear() - 3];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="page-title">Awards</h1>
          <p className="text-label text-ink-muted">Employee of the Week, Month and Year. The current ones show on everyone's dashboard.</p>
        </div>
        <button type="button" className="btn-primary" onClick={() => setDialog({ kind: "give" })}>
          <Plus size={16} aria-hidden="true" /> Give an award
        </button>
      </div>

      {message && (
        <p role="status" className="flex items-start justify-between gap-3 rounded-md border border-green-200 bg-green-50 p-2.5 text-label text-green-800">
          <span>{message}</span>
          <button type="button" className="text-green-800 underline" onClick={() => setMessage("")}>
            Dismiss
          </button>
        </p>
      )}

      <div className="card flex flex-wrap items-end gap-3 p-3">
        <div>
          <label htmlFor="awards-year" className="mb-1 block text-label font-medium text-ink-label">
            Year
          </label>
          <select id="awards-year" value={year} onChange={(e) => setYear(Number(e.target.value))}>
            {years.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="awards-type" className="mb-1 block text-label font-medium text-ink-label">
            Award
          </label>
          <select id="awards-type" value={type} onChange={(e) => setType(e.target.value)}>
            <option value="">All awards</option>
            {AWARD_TYPES.map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="awards-status" className="mb-1 block text-label font-medium text-ink-label">
            Status
          </label>
          <select id="awards-status" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="active">Active</option>
            <option value="withdrawn">Withdrawn</option>
            <option value="">All</option>
          </select>
        </div>
      </div>

      {state.error && (
        <p role="alert" className="rounded-md border border-red-200 bg-red-50 p-3 text-label text-red-700">
          {state.error}
        </p>
      )}

      {state.loading ? (
        <div className="card h-40 animate-pulse bg-surface-subtle" aria-busy="true" aria-label="Awards: loading" />
      ) : !state.awards.length && !state.error ? (
        <div className="card flex flex-col items-center gap-2 p-8 text-center">
          <Trophy size={28} className="text-ink-muted" aria-hidden="true" />
          <p className="text-ui text-ink">No awards for {year} with these filters.</p>
        </div>
      ) : (
        <ul className="grid gap-3 md:grid-cols-2">
          {state.awards.map((award) => (
            <li key={award._id} className={`card flex min-w-0 flex-col gap-2 p-3 ${award.status === "withdrawn" ? "opacity-75" : ""}`}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-label font-semibold uppercase tracking-wide text-tag-award-fg">{award.typeLabel}</p>
                  <p className="text-label text-ink-muted">{award.periodLabel}</p>
                </div>
                <span className={`badge ${award.status === "active" ? "badge-ok" : "badge-neutral"}`}>{award.status === "active" ? "Active" : "Withdrawn"}</span>
              </div>
              <div className="min-w-0">
                <p className="truncate text-ui font-semibold text-ink" title={award.employee?.name}>
                  {award.employee?.name}
                </p>
                {award.employee?.designation && <p className="truncate text-label text-ink-muted">{award.employee.designation}</p>}
              </div>
              <p className="whitespace-pre-line break-words text-label text-ink">{award.reason}</p>
              <p className="text-label text-ink-muted">
                Given by {award.givenBy || "HR"}
                {award.status === "withdrawn" && award.withdrawnBy ? ` · withdrawn by ${award.withdrawnBy}` : ""}
                {award.withdrawReason ? `: ${award.withdrawReason}` : ""}
              </p>
              <div className="mt-auto flex flex-wrap gap-2 pt-1">
                {award.status === "active" && (
                  <>
                    <button type="button" className="btn-secondary btn-sm" onClick={() => setDialog({ kind: "edit", award })}>
                      <Pencil size={14} aria-hidden="true" /> Change
                    </button>
                    <button type="button" className="btn-secondary btn-sm" onClick={() => setDialog({ kind: "withdraw", award })}>
                      <Undo2 size={14} aria-hidden="true" /> Withdraw
                    </button>
                  </>
                )}
                <button type="button" className="btn-secondary btn-sm" onClick={() => setDialog({ kind: "history", award })}>
                  <History size={14} aria-hidden="true" /> History
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {dialog?.kind === "give" && <AwardFormDialog onClose={close} onSaved={saved} />}
      {dialog?.kind === "edit" && <AwardFormDialog award={dialog.award} onClose={close} onSaved={saved} />}
      {dialog?.kind === "withdraw" && <WithdrawDialog award={dialog.award} onClose={close} onSaved={saved} />}
      {dialog?.kind === "history" && <HistoryDialog award={dialog.award} onClose={close} />}
    </div>
  );
}
