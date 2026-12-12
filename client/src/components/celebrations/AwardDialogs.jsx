import { useEffect, useState } from "react";

import { errMsg } from "../../api";
import Dialog from "./Dialog";
import { AWARD_TYPES, REASON_MAX, REASON_MIN, awardTypeLabel, celebrationsApi } from "./celebrationUtils";

const fieldClass = "w-full";
const labelClass = "mb-1 block text-label font-medium text-ink-label";

const todayIST = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());

// The period input for each type, as the date the server expects (any day
// inside the period).
function PeriodInput({ type, value, onChange }) {
  if (type === "month") {
    return <input id="award-period" type="month" required className={fieldClass} value={value.slice(0, 7)} onChange={(e) => onChange(e.target.value ? `${e.target.value}-01` : "")} />;
  }
  if (type === "year") {
    const year = Number(todayIST().slice(0, 4));
    return (
      <select id="award-period" className={fieldClass} value={value.slice(0, 4)} onChange={(e) => onChange(`${e.target.value}-01-01`)}>
        {[year + 1, year, year - 1, year - 2].map((y) => (
          <option key={y} value={y}>
            {y}
          </option>
        ))}
      </select>
    );
  }
  return <input id="award-period" type="date" required className={fieldClass} value={value} onChange={(e) => onChange(e.target.value)} />;
}

const PERIOD_HINT = { week: "Any day in the week: the award covers Monday to Sunday.", month: "The month the award is for.", year: "The year the award is for." };

// Give an award, or change one (award given: edit mode).
export function AwardFormDialog({ award, initialType, onClose, onSaved }) {
  const editing = Boolean(award);
  const [form, setForm] = useState({
    type: award?.type || initialType || "month",
    date: award?.periodStart || todayIST(),
    employee: award?.employee?._id || "",
    reason: award?.reason || "",
  });
  const [people, setPeople] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    celebrationsApi
      .candidates()
      .then((data) => alive && setPeople(data.employees || []))
      .catch((err) => alive && setError(errMsg(err)));
    return () => {
      alive = false;
    };
  }, []);

  const set = (key) => (value) => setForm((f) => ({ ...f, [key]: value }));
  const reasonLength = form.reason.trim().length;

  const submit = async (event) => {
    event.preventDefault();
    if (!form.employee) return setError("Choose the employee.");
    if (!form.date) return setError("Choose the period.");
    if (reasonLength < REASON_MIN) return setError(`Give a reason of at least ${REASON_MIN} characters.`);
    setBusy(true);
    setError("");
    try {
      const body = { ...form, reason: form.reason.trim() };
      if (editing) {
        const changes = {};
        if (body.employee !== award.employee?._id) changes.employee = body.employee;
        if (body.type !== award.type) changes.type = body.type;
        if (body.date !== award.periodStart) changes.date = body.date;
        if (body.reason !== award.reason) changes.reason = body.reason;
        if (!Object.keys(changes).length) {
          setBusy(false);
          return onClose();
        }
        await celebrationsApi.update(award._id, changes);
      } else {
        await celebrationsApi.give(body);
      }
      onSaved(editing ? "Award changed." : "Award given. The winner has been notified.");
    } catch (err) {
      setError(errMsg(err));
      setBusy(false);
    }
  };

  // The current winner stays listed while editing, even if no longer in
  // the active list.
  const options = people || [];
  const missing = editing && award.employee && !options.some((p) => p._id === award.employee._id) ? [award.employee] : [];

  return (
    <Dialog
      title={editing ? "Change award" : "Give an award"}
      description={editing ? `${awardTypeLabel(award.type)}, ${award.periodLabel}` : "One award per type and period. The winner gets a notification."}
      onClose={onClose}
      busy={busy}
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="submit" form="award-form" className="btn-primary" disabled={busy || !people}>
            {busy ? "Saving…" : editing ? "Save changes" : "Give award"}
          </button>
        </>
      }
    >
      <form id="award-form" onSubmit={submit} className="space-y-3" noValidate>
        <div>
          <label htmlFor="award-type" className={labelClass}>
            Award
          </label>
          <select id="award-type" className={fieldClass} value={form.type} onChange={(e) => set("type")(e.target.value)}>
            {AWARD_TYPES.map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="award-period" className={labelClass}>
            Period
          </label>
          <PeriodInput type={form.type} value={form.date} onChange={set("date")} />
          <p className="mt-1 text-label text-ink-muted">{PERIOD_HINT[form.type]}</p>
        </div>
        <div>
          <label htmlFor="award-employee" className={labelClass}>
            Employee
          </label>
          <select id="award-employee" className={fieldClass} value={form.employee} onChange={(e) => set("employee")(e.target.value)} disabled={!people}>
            <option value="">{people ? "Choose an employee" : "Loading…"}</option>
            {[...missing, ...options].map((p) => (
              <option key={p._id} value={p._id}>
                {p.name}
                {p.employeeId ? ` (${p.employeeId})` : ""}
                {p.department ? ` · ${p.department}` : ""}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="award-reason" className={labelClass}>
            Reason
          </label>
          <textarea
            id="award-reason"
            rows={4}
            maxLength={REASON_MAX}
            className={`${fieldClass} resize-y py-1.5`}
            value={form.reason}
            onChange={(e) => set("reason")(e.target.value)}
            placeholder="What they did, in a sentence or two. Everyone can see it."
          />
          <p className={`mt-1 text-right text-label ${reasonLength > REASON_MAX - 20 ? "text-error" : "text-ink-muted"}`} aria-live="polite">
            {form.reason.length} / {REASON_MAX}
          </p>
        </div>
        {error && (
          <p role="alert" className="rounded-md bg-red-50 p-2.5 text-label text-red-700">
            {error}
          </p>
        )}
      </form>
    </Dialog>
  );
}

export function WithdrawDialog({ award, onClose, onSaved }) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const confirm = async () => {
    setBusy(true);
    setError("");
    try {
      await celebrationsApi.withdraw(award._id, reason.trim());
      onSaved("Award withdrawn.");
    } catch (err) {
      setError(errMsg(err));
      setBusy(false);
    }
  };

  return (
    <Dialog
      title="Withdraw award?"
      description={`${award.typeLabel}, ${award.periodLabel}: ${award.employee?.name || ""}`}
      onClose={onClose}
      busy={busy}
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={onClose} disabled={busy}>
            Keep it
          </button>
          <button type="button" className="btn-danger" onClick={confirm} disabled={busy}>
            {busy ? "Withdrawing…" : "Withdraw award"}
          </button>
        </>
      }
    >
      <p className="mb-3 text-ui text-ink">It disappears from the dashboard and the employee's Profile. It stays in the history, and another award can then be given for this period.</p>
      <label htmlFor="withdraw-reason" className={labelClass}>
        Reason (optional, kept in the history)
      </label>
      <textarea id="withdraw-reason" rows={3} maxLength={300} className={`${fieldClass} resize-y py-1.5`} value={reason} onChange={(e) => setReason(e.target.value)} />
      {error && (
        <p role="alert" className="mt-3 rounded-md bg-red-50 p-2.5 text-label text-red-700">
          {error}
        </p>
      )}
    </Dialog>
  );
}

const ACTION_LABEL = { given: "Given", updated: "Changed", withdrawn: "Withdrawn" };
const FIELD_LABEL = { employee: "Employee", type: "Award", periodKey: "Period", reason: "Reason" };
const show = (key, value) => (key === "type" ? awardTypeLabel(value) : String(value ?? ""));

export function HistoryDialog({ award, onClose }) {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;
    celebrationsApi
      .history(award._id)
      .then((data) => alive && setRows(data.history || []))
      .catch((err) => alive && setError(errMsg(err)));
    return () => {
      alive = false;
    };
  }, [award._id]);

  return (
    <Dialog
      title="Award history"
      description={`${award.typeLabel}, ${award.periodLabel}`}
      onClose={onClose}
      footer={
        <button type="button" className="btn-secondary" onClick={onClose}>
          Close
        </button>
      }
    >
      {error && (
        <p role="alert" className="rounded-md bg-red-50 p-2.5 text-label text-red-700">
          {error}
        </p>
      )}
      {!rows && !error && <div className="h-16 animate-pulse rounded bg-surface-subtle" aria-busy="true" aria-label="History: loading" />}
      {rows && (
        <ol className="space-y-2.5">
          {rows.map((row, i) => (
            <li key={i} className="rounded-md border border-divider p-2.5">
              <p className="text-ui font-medium text-ink">
                {ACTION_LABEL[row.action] || row.action}
                <span className="font-normal text-ink-muted">
                  {" "}
                  · {new Date(row.performedAt).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" })}
                  {row.performedBy ? ` · ${row.performedBy}` : ""}
                </span>
              </p>
              {row.action === "given" && row.details && <p className="break-words text-label text-ink-muted">To {row.details.employee}: {row.details.reason}</p>}
              {row.action === "updated" && row.details?.after && (
                <ul className="mt-1 space-y-0.5">
                  {Object.keys(row.details.after).map((key) => (
                    <li key={key} className="break-words text-label text-ink-muted">
                      {FIELD_LABEL[key] || key}: {show(key, row.details.before?.[key])} → {show(key, row.details.after[key])}
                    </li>
                  ))}
                </ul>
              )}
              {row.reason && <p className="break-words text-label text-ink-muted">Reason: {row.reason}</p>}
            </li>
          ))}
        </ol>
      )}
    </Dialog>
  );
}
