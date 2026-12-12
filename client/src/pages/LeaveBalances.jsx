import { useEffect, useMemo, useState } from "react";
import { Scale, Search, X } from "lucide-react";

import api, { errMsg } from "../api";
import { useAuth } from "../hooks/useAuth";
import { scopeOf, SCOPES } from "../utils/access";
import Alert from "../components/shared/Alert";
import { BalanceChips, EmployeeLedger, LedgerTable } from "../components/leave/LeaveLedger";

// Leave balances (docs/LEAVE_POLICY.md).
//   everyone with an employee profile: own balances and ledger
//   managers: their direct and indirect reports
//   HR: everyone, and adjust a balance with a reason (audited)

function MyBalances() {
  const [state, setState] = useState({ data: null, error: "" });

  useEffect(() => {
    let ignore = false;
    api
      .get("/leave-balances/me")
      .then(({ data }) => !ignore && setState({ data, error: "" }))
      .catch((error) => !ignore && setState({ data: null, error: errMsg(error) }));
    return () => {
      ignore = true;
    };
  }, []);

  if (state.error) return <Alert msg={{ type: "error", text: state.error }} />;
  if (!state.data) return <p className="text-sm text-slate-500">Loading…</p>;
  return (
    <div className="space-y-4">
      <section className="card p-5">
        <h2 className="mb-3 text-base font-semibold text-slate-900">Balances</h2>
        <BalanceChips balances={state.data.balances} />
      </section>
      <section className="card p-5">
        <h2 className="mb-3 text-base font-semibold text-slate-900">Ledger</h2>
        <LedgerTable entries={state.data.ledger} />
      </section>
    </div>
  );
}

function AdjustForm({ employee, types, onDone, onClose }) {
  const [values, setValues] = useState({ leaveType: types[0]?.code || "EL", days: "", reason: "" });
  const [errors, setErrors] = useState({});
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);

  const set = (name, value) => {
    setValues((current) => ({ ...current, [name]: value }));
    setErrors((current) => ({ ...current, [name]: undefined }));
  };

  const submit = async (event) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setMsg(null);
    try {
      const { data } = await api.post(`/leave-balances/${employee._id}/adjust`, { ...values, days: Number(values.days) });
      onDone(`${employee.name}: ${data.leaveType} ${data.days > 0 ? "+" : ""}${data.days}, balance now ${data.balanceAfter}.`);
    } catch (error) {
      setErrors(error.response?.data?.fields || {});
      setMsg({ type: "error", text: errMsg(error) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-3 rounded-xl border border-amber-200 bg-amber-50/60 p-4" noValidate>
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-slate-900">Adjust {employee.name}&apos;s balance</h3>
        <button type="button" className="rounded-lg p-1.5 text-slate-500 hover:bg-white" aria-label="Close" onClick={onClose}>
          <X size={15} aria-hidden="true" />
        </button>
      </div>
      <Alert msg={msg} />
      <div className="grid gap-3 sm:grid-cols-[10rem_8rem_1fr]">
        <label className="text-xs font-semibold text-slate-600">
          Leave type
          <select className="field-control mt-1 h-10 w-full" value={values.leaveType} onChange={(event) => set("leaveType", event.target.value)}>
            {types.map((type) => (
              <option key={type.code} value={type.code}>
                {type.name}
              </option>
            ))}
          </select>
          {errors.leaveType && <span className="mt-1 block font-normal text-red-700">{errors.leaveType}</span>}
        </label>
        <label className="text-xs font-semibold text-slate-600">
          Days (+ / −)
          <input
            type="number"
            step="0.5"
            className="field-control mt-1 h-10 w-full"
            placeholder="e.g. 2 or -0.5"
            value={values.days}
            onChange={(event) => set("days", event.target.value)}
          />
          {errors.days && <span className="mt-1 block font-normal text-red-700">{errors.days}</span>}
        </label>
        <label className="text-xs font-semibold text-slate-600">
          Reason (kept in the audit trail)
          <input className="field-control mt-1 h-10 w-full" maxLength={500} value={values.reason} onChange={(event) => set("reason", event.target.value)} />
          {errors.reason && <span className="mt-1 block font-normal text-red-700">{errors.reason}</span>}
        </label>
      </div>
      <div className="flex justify-end">
        <button type="submit" className="btn-primary h-9 px-4" disabled={busy}>
          {busy ? "Saving…" : "Save adjustment"}
        </button>
      </div>
    </form>
  );
}

function TeamBalances() {
  const [state, setState] = useState({ key: null, data: null, error: "" });
  const [reloadKey, setReloadKey] = useState(0);
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState(null);
  const [adjusting, setAdjusting] = useState(null);
  const [msg, setMsg] = useState(null);

  useEffect(() => {
    let ignore = false;
    api
      .get("/leave-balances")
      .then(({ data }) => !ignore && setState({ key: reloadKey, data, error: "" }))
      .catch((error) => !ignore && setState({ key: reloadKey, data: null, error: errMsg(error) }));
    return () => {
      ignore = true;
    };
  }, [reloadKey]);

  const rows = useMemo(() => {
    const query = search.trim().toLowerCase();
    const all = state.data?.rows || [];
    if (!query) return all;
    return all.filter(({ employee }) => `${employee.name} ${employee.employeeId} ${employee.department}`.toLowerCase().includes(query));
  }, [state.data, search]);

  if (state.error) return <Alert msg={{ type: "error", text: state.error }} />;
  if (!state.data) return <p className="text-sm text-slate-500">Loading…</p>;
  const { types, canAdjust } = state.data;

  return (
    <div className="space-y-4">
      <Alert msg={msg} />
      <div className="relative max-w-sm">
        <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
        <input className="field-control h-10 w-full pl-9" placeholder="Search name, ID or department" aria-label="Search employees" value={search} onChange={(event) => setSearch(event.target.value)} />
      </div>
      <section className="card overflow-x-auto p-0">
        <table className="w-full min-w-[640px] text-left text-sm">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wider text-slate-500">
              <th className="px-4 py-3 font-semibold">Employee</th>
              {types.map((type) => (
                <th key={type.code} className="px-4 py-3 text-right font-semibold">
                  {type.name}
                </th>
              ))}
              <th className="px-4 py-3">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map(({ employee, balances }) => {
              const byCode = new Map(balances.map((item) => [item.code, item.balance]));
              const open = selected === employee._id;
              return (
                <tr key={employee._id} className={open ? "bg-indigo-50/40" : undefined}>
                  <td className="px-4 py-3">
                    <p className="font-semibold text-slate-800">{employee.name}</p>
                    <p className="text-xs text-slate-500">
                      {employee.employeeId}
                      {employee.department ? ` · ${employee.department}` : ""}
                    </p>
                  </td>
                  {types.map((type) => {
                    const value = byCode.get(type.code) ?? 0;
                    return (
                      <td key={type.code} className={`px-4 py-3 text-right font-semibold ${value < 0 ? "text-rose-700" : "text-slate-800"}`}>
                        {value}
                      </td>
                    );
                  })}
                  <td className="px-4 py-3 text-right">
                    <span className="inline-flex gap-1.5">
                      <button type="button" className="btn-secondary h-8 px-3 text-xs" onClick={() => setSelected(open ? null : employee._id)} aria-expanded={open}>
                        {open ? "Hide ledger" : "Ledger"}
                      </button>
                      {canAdjust && (
                        <button
                          type="button"
                          className="h-8 rounded-lg border border-amber-200 px-3 text-xs font-semibold text-amber-700 hover:bg-amber-50"
                          onClick={() => {
                            setSelected(employee._id);
                            setAdjusting(employee);
                            setMsg(null);
                          }}
                        >
                          Adjust
                        </button>
                      )}
                    </span>
                  </td>
                </tr>
              );
            })}
            {!rows.length && (
              <tr>
                <td colSpan={types.length + 2} className="px-4 py-8 text-center text-sm text-slate-500">
                  No employees found.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </section>

      {selected && (
        <section className="card space-y-4 p-5">
          <h2 className="text-base font-semibold text-slate-900">
            {rows.find((row) => row.employee._id === selected)?.employee.name || "Employee"}: ledger
          </h2>
          {adjusting?._id === selected && (
            <AdjustForm
              employee={adjusting}
              types={types}
              onClose={() => setAdjusting(null)}
              onDone={(text) => {
                setAdjusting(null);
                setMsg({ type: "ok", text });
                setReloadKey((key) => key + 1);
              }}
            />
          )}
          <EmployeeLedger employeeId={selected} reloadKey={reloadKey} />
        </section>
      )}
    </div>
  );
}

export default function LeaveBalances() {
  const { user } = useAuth();
  // Everyone's balances with leave.org.read, the team's with leave.team.read.
  const isHr = scopeOf(user, SCOPES.leave) === "org";
  const isManager = scopeOf(user, SCOPES.leave) === "team";
  const [view, setView] = useState(isHr ? "team" : "mine");

  return (
    <div className="min-h-full space-y-6 pb-8">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <div className="mb-2 flex items-center gap-2 text-indigo-600">
            <Scale size={18} aria-hidden="true" />
            <span className="text-xs font-semibold uppercase tracking-wider">Leave</span>
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">Leave balances</h1>
          <p className="mt-1 text-sm text-slate-500">
            {isHr && view === "team"
              ? "Every employee's balances and ledger. Adjustments need a reason and are audited."
              : isHr
                ? "Your own balances and every credit and debit behind them."
              : isManager
                ? "Your balances, and those of the employees who report to you."
                : "Your balances and every credit and debit behind them."}
          </p>
        </div>
        {(isManager || isHr) && (
          <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1" role="tablist" aria-label="Whose balances">
            {[
              ["mine", "Mine"],
              ["team", isHr ? "Everyone" : "Team"],
            ].map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={view === key}
                className={`rounded-lg px-4 py-1.5 text-sm font-semibold ${view === key ? "bg-indigo-600 text-white" : "text-slate-600 hover:bg-slate-50"}`}
                onClick={() => setView(key)}
              >
                {label}
              </button>
            ))}
          </div>
        )}
      </div>
      {view === "team" && (isHr || isManager) ? <TeamBalances /> : <MyBalances />}
    </div>
  );
}
