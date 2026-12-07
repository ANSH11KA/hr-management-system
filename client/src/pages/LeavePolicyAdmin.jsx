import { useEffect, useState } from "react";
import { CalendarRange, History, ListChecks, Settings2, TrendingDown, Workflow } from "lucide-react";

import api, { errMsg } from "../api";
import Alert from "../components/shared/Alert";
import ApprovalChainSettings from "../components/leave/ApprovalChainSettings";

// HR: leave policy administration (docs/LEAVE_POLICY.md).
//   leave types        configure paid, accrual, negative balance, active
//   policy start date  preview, then apply the EL backfill
//   re-evaluation      approved leave recorded as LOP for lack of balance
//   LOP feed           per employee per month, for payroll
//   audit              recent HR leave-policy actions

const thisMonth = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }).slice(0, 7);
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

const fmtDay = (value) => {
  if (!value) return "—";
  const [y, m, d] = value.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });
};

function Section({ icon: Icon, title, description, children }) {
  return (
    <section className="card space-y-4 p-5">
      <div className="flex items-start gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
          <Icon size={18} aria-hidden="true" />
        </span>
        <div>
          <h2 className="text-base font-semibold text-slate-900">{title}</h2>
          {description && <p className="mt-0.5 text-sm text-slate-500">{description}</p>}
        </div>
      </div>
      {children}
    </section>
  );
}

function LeaveTypeRow({ type, onSaved }) {
  const [editing, setEditing] = useState(false);
  const [values, setValues] = useState(null);
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);

  const start = () => {
    setValues({
      name: type.name,
      paid: type.paid,
      allowNegative: Boolean(type.allowNegative),
      isActive: type.isActive !== false,
      monthlyDays: type.accrual?.monthlyDays ?? 0,
      joiningCutoffDay: type.accrual?.joiningCutoffDay ?? 15,
    });
    setMsg(null);
    setEditing(true);
  };

  const save = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const body = { name: values.name, paid: values.paid, allowNegative: values.allowNegative, isActive: values.isActive };
      if (type.accrual?.kind === "monthly") body.accrual = { monthlyDays: Number(values.monthlyDays), joiningCutoffDay: Number(values.joiningCutoffDay) };
      await api.put(`/leave-types/${type.code}`, body);
      setEditing(false);
      onSaved(`${type.code} saved.`);
    } catch (error) {
      setMsg({ type: "error", text: errMsg(error) });
    } finally {
      setBusy(false);
    }
  };

  const accrual =
    type.accrual?.kind === "monthly"
      ? `+${type.accrual.monthlyDays} on the 1st (joiners by the ${type.accrual.joiningCutoffDay}th)`
      : type.accrual?.kind === "comp_off"
        ? `Off-day work: half ${type.accrual.halfDayWorth}, full ${type.accrual.fullDayWorth}`
        : "None";

  if (!editing) {
    return (
      <tr>
        <td className="px-3 py-2 font-semibold text-slate-800">{type.code}</td>
        <td className="px-3 py-2">{type.name}</td>
        <td className="px-3 py-2">{type.paid ? "Paid" : "Loss of pay"}</td>
        <td className="px-3 py-2 text-slate-600">{accrual}</td>
        <td className="px-3 py-2 text-slate-600">{type.allowNegative ? "Allowed" : "No (excess is LOP)"}</td>
        <td className="px-3 py-2">{type.isActive !== false ? "Active" : "Inactive"}</td>
        <td className="px-3 py-2 text-right">
          <button type="button" className="btn-secondary h-8 px-3 text-xs" onClick={start}>
            Edit
          </button>
        </td>
      </tr>
    );
  }

  const set = (name, value) => setValues((current) => ({ ...current, [name]: value }));
  return (
    <tr className="bg-indigo-50/40">
      <td className="px-3 py-2 font-semibold text-slate-800">{type.code}</td>
      <td className="px-3 py-2">
        <input className="field-control h-9 w-full" aria-label="Name" value={values.name} maxLength={60} onChange={(event) => set("name", event.target.value)} />
      </td>
      <td className="px-3 py-2">
        <label className="inline-flex items-center gap-1.5 text-sm">
          <input type="checkbox" checked={values.paid} onChange={(event) => set("paid", event.target.checked)} /> Paid
        </label>
      </td>
      <td className="px-3 py-2">
        {type.accrual?.kind === "monthly" ? (
          <span className="inline-flex items-center gap-1 text-xs">
            +
            <input type="number" step="0.5" min="0" max="5" className="field-control h-8 w-16" aria-label="Days per month" value={values.monthlyDays} onChange={(event) => set("monthlyDays", event.target.value)} />
            / month, cutoff day
            <input type="number" min="1" max="31" className="field-control h-8 w-14" aria-label="Joining cutoff day" value={values.joiningCutoffDay} onChange={(event) => set("joiningCutoffDay", event.target.value)} />
          </span>
        ) : (
          <span className="text-slate-600">{accrual}</span>
        )}
      </td>
      <td className="px-3 py-2">
        <label className="inline-flex items-center gap-1.5 text-sm">
          <input type="checkbox" checked={values.allowNegative} onChange={(event) => set("allowNegative", event.target.checked)} /> Allow negative
        </label>
      </td>
      <td className="px-3 py-2">
        <label className="inline-flex items-center gap-1.5 text-sm">
          <input type="checkbox" checked={values.isActive} onChange={(event) => set("isActive", event.target.checked)} /> Active
        </label>
      </td>
      <td className="px-3 py-2 text-right">
        {msg && <p className="mb-1 text-xs text-red-700">{msg.text}</p>}
        <span className="inline-flex gap-1.5">
          <button type="button" className="btn-secondary h-8 px-3 text-xs" onClick={() => setEditing(false)} disabled={busy}>
            Cancel
          </button>
          <button type="button" className="btn-primary h-8 px-3 text-xs" onClick={save} disabled={busy}>
            Save
          </button>
        </span>
      </td>
    </tr>
  );
}

function LeaveTypes({ onChanged }) {
  const [types, setTypes] = useState(null);
  const [reload, setReload] = useState(0);
  const [msg, setMsg] = useState(null);

  useEffect(() => {
    let ignore = false;
    api
      .get("/leave-types")
      .then(({ data }) => !ignore && setTypes(data))
      .catch((error) => !ignore && setMsg({ type: "error", text: errMsg(error) }));
    return () => {
      ignore = true;
    };
  }, [reload]);

  return (
    <Section icon={Settings2} title="Leave types" description="Changes are audited. Carry forward is unlimited and comp-off never expires.">
      <Alert msg={msg} />
      {types && (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-xs uppercase tracking-wider text-slate-500">
                <th className="px-3 py-2 font-semibold">Code</th>
                <th className="px-3 py-2 font-semibold">Name</th>
                <th className="px-3 py-2 font-semibold">Pay</th>
                <th className="px-3 py-2 font-semibold">Accrual</th>
                <th className="px-3 py-2 font-semibold">Negative balance</th>
                <th className="px-3 py-2 font-semibold">Status</th>
                <th className="px-3 py-2">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {types.map((type) => (
                <LeaveTypeRow
                  key={type.code}
                  type={type}
                  onSaved={(text) => {
                    setMsg({ type: "ok", text });
                    setReload((value) => value + 1);
                    onChanged();
                  }}
                />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Section>
  );
}

function Backfill({ onChanged }) {
  const [current, setCurrent] = useState(undefined);
  const [date, setDate] = useState("");
  const [preview, setPreview] = useState(null);
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let ignore = false;
    api
      .get("/leave-policy/settings")
      .then(({ data }) => {
        if (ignore) return;
        setCurrent(data.policyStartDate || null);
        if (data.policyStartDate) setDate(data.policyStartDate);
      })
      .catch((error) => !ignore && setMsg({ type: "error", text: errMsg(error) }));
    return () => {
      ignore = true;
    };
  }, []);

  const run = async (action) => {
    if (busy) return;
    if (action === "apply" && !window.confirm(`Credit ${preview.credits} month(s) of ${preview.leaveType?.name} to ${preview.employees} employee(s) and set the policy start date to ${fmtDay(date)}?`)) return;
    setBusy(true);
    setMsg(null);
    try {
      const { data } = await api.post(`/leave-policy/backfill/${action}`, { policyStartDate: date });
      if (action === "preview") setPreview(data);
      else {
        setPreview(null);
        setCurrent(data.policyStartDate);
        setMsg({ type: "ok", text: `Applied: ${data.applied} credit(s).${data.failed?.length ? ` ${data.failed.length} employee(s) failed; apply again to retry.` : ""}` });
        onChanged();
      }
    } catch (error) {
      setMsg({ type: "error", text: errMsg(error) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Section
      icon={CalendarRange}
      title="Policy start date and opening balances"
      description="Credits 1 EL for every month from the later of the start date and the joining date (joiners after the 15th start the next month). Safe to apply again: months already credited are skipped. Until a start date is set, the monthly job credits nothing."
    >
      <p className="text-sm text-slate-600">Current start date: <strong>{current === undefined ? "…" : current ? fmtDay(current) : "not set"}</strong></p>
      <div className="flex flex-wrap items-end gap-2">
        <label className="text-xs font-semibold text-slate-600">
          Start date
          <input
            type="date"
            max={today()}
            className="field-control mt-1 h-10"
            value={date}
            onChange={(event) => {
              setDate(event.target.value);
              setPreview(null);
            }}
          />
        </label>
        <button type="button" className="btn-secondary h-10 px-4" onClick={() => run("preview")} disabled={!date || busy}>
          Preview
        </button>
        <button type="button" className="btn-primary h-10 px-4" onClick={() => run("apply")} disabled={!preview || busy}>
          Apply
        </button>
      </div>
      <Alert msg={msg} />
      {preview && (
        <div className="space-y-2">
          <p className="text-sm text-slate-700">
            {preview.credits} credit(s), {preview.days} day(s) for {preview.employees} employee(s).
            {preview.currentPolicyStartDate && preview.currentPolicyStartDate !== preview.policyStartDate
              ? ` The start date changes from ${fmtDay(preview.currentPolicyStartDate)}; credits already given are kept.`
              : ""}
          </p>
          {preview.rows.length > 0 && (
            <div className="max-h-72 overflow-auto rounded-lg border border-slate-200">
              <table className="w-full text-left text-sm">
                <thead className="sticky top-0 bg-slate-50 text-xs uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="px-3 py-2 font-semibold">Employee</th>
                    <th className="px-3 py-2 font-semibold">Joined</th>
                    <th className="px-3 py-2 font-semibold">Months</th>
                    <th className="px-3 py-2 text-right font-semibold">Days</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {preview.rows.map((row) => (
                    <tr key={row.employee._id}>
                      <td className="px-3 py-1.5">{row.employee.name} <span className="text-xs text-slate-400">{row.employee.employeeId}</span></td>
                      <td className="px-3 py-1.5">{fmtDay(row.joiningDate)}</td>
                      <td className="px-3 py-1.5">{row.from === row.to ? row.from : `${row.from} to ${row.to}`}</td>
                      <td className="px-3 py-1.5 text-right font-semibold">{row.days}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </Section>
  );
}

function Reevaluation({ reloadKey }) {
  const [preview, setPreview] = useState(null);
  const [selected, setSelected] = useState(new Set());
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const { data } = await api.get("/leave-policy/reevaluation");
      setPreview({ ...data, reloadKey });
      setSelected(new Set(data.changes.map((change) => String(change.leaveId))));
    } catch (error) {
      setMsg({ type: "error", text: errMsg(error) });
    } finally {
      setBusy(false);
    }
  };

  const apply = async () => {
    if (busy || !selected.size || !window.confirm(`Re-allocate ${selected.size} approved leave request(s) against the current balances?`)) return;
    setBusy(true);
    setMsg(null);
    try {
      const { data } = await api.post("/leave-policy/reevaluation/apply", { leaveIds: [...selected] });
      setPreview(null);
      setMsg({
        type: data.failed.length ? "error" : "ok",
        text: `Re-evaluated ${data.applied.length} request(s).${data.skipped.length ? ` ${data.skipped.length} no longer qualified.` : ""}${data.failed.length ? ` ${data.failed.length} employee(s) failed.` : ""}`,
      });
    } catch (error) {
      setMsg({ type: "error", text: errMsg(error) });
    } finally {
      setBusy(false);
    }
  };

  const stale = preview && preview.reloadKey !== reloadKey;
  const toggle = (id) =>
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <Section
      icon={ListChecks}
      title="Re-evaluate approved leave recorded as LOP"
      description="Approved paid leave that became loss of pay because there was no balance. Earliest first, LOP days become paid while the balance lasts. Run it after applying opening balances."
    >
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn-secondary h-10 px-4" onClick={load} disabled={busy}>
          Preview changes
        </button>
        <button type="button" className="btn-primary h-10 px-4" onClick={apply} disabled={busy || !preview || stale || !selected.size}>
          Apply selected ({selected.size})
        </button>
      </div>
      <Alert msg={msg} />
      {stale && <p className="text-sm text-amber-700">Balances changed since this preview. Preview again before applying.</p>}
      {preview && (
        preview.changes.length ? (
          <div className="max-h-80 overflow-auto rounded-lg border border-slate-200">
            <table className="w-full text-left text-sm">
              <thead className="sticky top-0 bg-slate-50 text-xs uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-3 py-2">
                    <span className="sr-only">Apply</span>
                  </th>
                  <th className="px-3 py-2 font-semibold">Employee</th>
                  <th className="px-3 py-2 font-semibold">Leave</th>
                  <th className="px-3 py-2 text-right font-semibold">Paid / LOP now</th>
                  <th className="px-3 py-2 text-right font-semibold">After</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {preview.changes.map((change) => {
                  const id = String(change.leaveId);
                  return (
                    <tr key={id}>
                      <td className="px-3 py-1.5">
                        <input type="checkbox" aria-label={`Apply to ${change.employee?.name}, ${change.startDate}`} checked={selected.has(id)} onChange={() => toggle(id)} />
                      </td>
                      <td className="px-3 py-1.5">{change.employee?.name} <span className="text-xs text-slate-400">{change.employee?.employeeId}</span></td>
                      <td className="px-3 py-1.5">
                        {change.leaveType} {fmtDay(change.startDate)}
                        {change.endDate !== change.startDate ? ` – ${fmtDay(change.endDate)}` : ""}
                      </td>
                      <td className="px-3 py-1.5 text-right">{change.before.paidDays} / {change.before.unpaidDays}</td>
                      <td className="px-3 py-1.5 text-right font-semibold text-emerald-700">{change.after.paidDays} / {change.after.unpaidDays}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-sm text-slate-500">Nothing to change: no approved paid leave has LOP days that the current balances could cover.</p>
        )
      )}
    </Section>
  );
}

function LopFeed() {
  const [month, setMonth] = useState(thisMonth());
  const [state, setState] = useState({ month: null, data: null, error: "" });

  useEffect(() => {
    if (!month) return undefined;
    let ignore = false;
    api
      .get("/leave-policy/lop", { params: { month } })
      .then(({ data }) => !ignore && setState({ month, data, error: "" }))
      .catch((error) => !ignore && setState({ month, data: null, error: errMsg(error) }));
    return () => {
      ignore = true;
    };
  }, [month]);

  const rows = state.month === month ? state.data?.rows || [] : [];
  const total = rows.reduce((sum, row) => sum + row.lopDays, 0);

  return (
    <Section
      icon={TrendingDown}
      title="Loss of pay by month"
      description="LOP days from unpaid leave (including paid leave beyond the balance), Absent working days, and 0.5 for a Half day not covered by leave. Absences count only for days that are over. API: GET /api/leave-policy/lop?month=YYYY-MM."
    >
      <label className="text-xs font-semibold text-slate-600">
        Month
        <input type="month" className="field-control mt-1 h-10" value={month} onChange={(event) => setMonth(event.target.value)} />
      </label>
      {state.error && state.month === month && <Alert msg={{ type: "error", text: state.error }} />}
      {state.month !== month && <p className="text-sm text-slate-500">Loading…</p>}
      {state.month === month && state.data && (
        <div className="max-h-96 overflow-auto rounded-lg border border-slate-200">
          <table className="w-full text-left text-sm">
            <thead className="sticky top-0 bg-slate-50 text-xs uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-3 py-2 font-semibold">Employee</th>
                <th className="px-3 py-2 text-right font-semibold">Unpaid leave</th>
                <th className="px-3 py-2 text-right font-semibold">Absent</th>
                <th className="px-3 py-2 text-right font-semibold">Half days</th>
                <th className="px-3 py-2 text-right font-semibold">LOP days</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((row) => (
                <tr key={row.employee._id} className={row.lopDays > 0 ? undefined : "text-slate-400"}>
                  <td className="px-3 py-1.5">
                    <span className={row.lopDays > 0 ? "font-medium text-slate-800" : undefined}>{row.employee.name}</span>{" "}
                    <span className="text-xs text-slate-400">{row.employee.employeeId}</span>
                    {row.lopDays > 0 && (
                      <span className="block text-xs text-slate-500">
                        {row.days.map((day) => `${day.date.slice(8)}${day.days !== 1 ? ` (${day.days})` : ""}${day.reason === "absent" ? " absent" : day.reason === "half_day" ? " half day" : ` ${day.leaveType}`}`).join(", ")}
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-1.5 text-right">{row.leaveLopDays}</td>
                  <td className="px-3 py-1.5 text-right">{row.absentDays}</td>
                  <td className="px-3 py-1.5 text-right">{row.halfDayLopDays}</td>
                  <td className="px-3 py-1.5 text-right font-semibold">{row.lopDays}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t border-slate-200 bg-slate-50 font-semibold">
                <td className="px-3 py-2">Total ({rows.length} employees)</td>
                <td colSpan={3} />
                <td className="px-3 py-2 text-right">{Math.round(total * 100) / 100}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </Section>
  );
}

const AUDIT_LABELS = {
  leave_type_updated: "Leave type changed",
  policy_start_set: "Policy start date set",
  backfill_applied: "Backfill applied",
  balance_adjusted: "Balance adjusted",
  leave_reevaluated: "Leave re-evaluated",
};

const auditDetail = (item) => {
  const d = item.details || {};
  switch (item.action) {
    case "leave_type_updated":
      return `${item.leaveType}: ${Object.entries(d.changes || {}).map(([key, value]) => `${key} → ${value}`).join(", ")}`;
    case "policy_start_set":
      return `${d.from ? fmtDay(d.from) : "not set"} → ${fmtDay(d.to)}`;
    case "backfill_applied":
      return `${d.credits} credit(s) for ${d.employees} employee(s) from ${fmtDay(d.policyStartDate)}`;
    case "balance_adjusted":
      return `${item.leaveType} ${d.days > 0 ? "+" : ""}${d.days} (${d.balanceBefore} → ${d.balanceAfter}): ${item.reason}`;
    case "leave_reevaluated":
      return `${item.leaveType} paid ${d.before?.paidDays} → ${d.after?.paidDays}, LOP ${d.before?.unpaidDays} → ${d.after?.unpaidDays}`;
    default:
      return "";
  }
};

function Audit({ reloadKey }) {
  const [state, setState] = useState({ key: null, items: [], error: "" });

  useEffect(() => {
    let ignore = false;
    api
      .get("/leave-policy/audit")
      .then(({ data }) => !ignore && setState({ key: reloadKey, items: data, error: "" }))
      .catch((error) => !ignore && setState({ key: reloadKey, items: [], error: errMsg(error) }));
    return () => {
      ignore = true;
    };
  }, [reloadKey]);

  const name = (employee) => [employee?.personal?.firstName, employee?.personal?.lastName].filter(Boolean).join(" ") || employee?.employeeId;

  return (
    <Section icon={History} title="Audit trail" description="Recent HR leave-policy actions. Entries can't be changed or deleted.">
      {state.error && <Alert msg={{ type: "error", text: state.error }} />}
      {state.key === null && <p className="text-sm text-slate-500">Loading…</p>}
      {state.key !== null && !state.items.length && !state.error && <p className="text-sm text-slate-500">No actions yet.</p>}
      <ul className="divide-y divide-slate-100 text-sm">
        {state.items.map((item) => (
          <li key={item._id} className="flex flex-wrap gap-x-3 gap-y-0.5 py-2">
            <span className="w-40 shrink-0 text-xs text-slate-500">
              {new Date(item.performedAt).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" })}
            </span>
            <span className="font-semibold text-slate-800">{AUDIT_LABELS[item.action] || item.action}</span>
            {item.employee && <span className="text-slate-600">{name(item.employee)}</span>}
            <span className="min-w-0 flex-1 text-slate-600">{auditDetail(item)}</span>
            <span className="text-xs text-slate-400">{item.performedBy?.name}</span>
          </li>
        ))}
      </ul>
    </Section>
  );
}

export default function LeavePolicyAdmin() {
  const [reloadKey, setReloadKey] = useState(0);
  const changed = () => setReloadKey((key) => key + 1);

  return (
    <div className="min-h-full space-y-6 pb-8">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">Leave policy</h1>
        <p className="mt-1 text-sm text-slate-500">
          Leave types, opening balances, re-evaluation and the loss-of-pay feed. The monthly EL and comp-off credits run as a daily job.
        </p>
      </div>
      <LeaveTypes onChanged={changed} />
      <Section
        icon={Workflow}
        title="Approval chain"
        description="Who approves a leave request, level by level. Leave it empty for one step: the manager, or HR when there is none."
      >
        <ApprovalChainSettings />
      </Section>
      <Backfill onChanged={changed} />
      <Reevaluation reloadKey={reloadKey} />
      <LopFeed />
      <Audit reloadKey={reloadKey} />
    </div>
  );
}
