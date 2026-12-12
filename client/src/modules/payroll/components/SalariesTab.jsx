// Employee salaries: each active employee's salary in force, assigning or
// revising one (with a preview of gross and estimated net), the history,
// and proposals from the old records waiting for confirmation.
import { useCallback, useEffect, useMemo, useState } from "react";
import { History, Pencil, Search, X } from "lucide-react";

import { payrollApi } from "../payrollApi";
import { useApi } from "../useApi";
import { ASSIGNMENT_REASONS, annualFromMonthly, dateTime, has, money, rupeesInput, salariesEmptyText } from "../payrollFormat";
import { Badge, Card, Empty, Field, Loading, Notice } from "../payrollUi";
import { buttonClass, errorNotice, inputClass, tableClass } from "../payrollStyles";

const today = () => new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);

function Breakdown({ breakdown, simple = false }) {
  if (!breakdown) return null;
  const earnings = simple ? breakdown.earnings.filter((line) => line.amount !== 0) : breakdown.earnings;
  return (
    <div className="grid grid-cols-1 gap-3 rounded-xl bg-slate-50 p-3 text-sm sm:grid-cols-2">
      <div>
        <p className="mb-1 text-xs font-bold uppercase text-slate-500">Monthly earnings</p>
        {earnings.map((line) => (
          <p key={line.code} className="flex justify-between">
            <span>{line.name}</span>
            <span>{money(line.amount)}</span>
          </p>
        ))}
        <p className="mt-1 flex justify-between border-t border-slate-200 pt-1 font-semibold">
          <span>Gross</span>
          <span>{money(breakdown.gross)}</span>
        </p>
      </div>
      <div>
        <p className="mb-1 text-xs font-bold uppercase text-slate-500">Estimated deductions</p>
        {breakdown.deductions.map((line) => (
          <p key={line.code} className="flex justify-between">
            <span>{line.name}</span>
            <span>{money(line.amount)}</span>
          </p>
        ))}
        <p className="mt-1 flex justify-between border-t border-slate-200 pt-1 font-semibold">
          <span>Estimated net</span>
          <span>{money(breakdown.estimatedNet)}</span>
        </p>
        {breakdown.employer.map((line) => (
          <p key={line.code} className="flex justify-between text-xs text-slate-500">
            <span>{line.name} (employer)</span>
            <span>{money(line.amount)}</span>
          </p>
        ))}
        <p className="mt-1 text-xs text-slate-500">
          CTC {money(breakdown.annualCtc)} a year · {money(breakdown.monthlyCtc)} a month
        </p>
      </div>
      {(breakdown.notes || []).map((note) => (
        <p key={note} className="text-xs text-amber-700 sm:col-span-2">
          {note}
        </p>
      ))}
    </div>
  );
}

// simple: the company is on simple payroll, so a monthly salary is entered
// and saved as 12 times that (annualFromMonthly).
function AssignForm({ row, templates, simple = false, onDone, onCancel }) {
  const current = row.current;
  const [form, setForm] = useState({
    templateId: templates.find((t) => t.isDefault)?._id || templates[0]?._id || "",
    annualCtc: current ? rupeesInput(current.annualCtc) : "",
    monthly: current ? rupeesInput(Math.round(current.annualCtc / 12)) : "",
    effectiveFrom: today(),
    reason: current ? "revision" : "joining",
    note: "",
  });
  const [preview, setPreview] = useState(null);
  const [notice, setNotice] = useState(null);
  const [busy, setBusy] = useState(false);
  const { monthly, ...rest } = form;
  const annual = simple ? annualFromMonthly(monthly) : null;
  const body = { ...rest, ...(simple ? { annualCtc: annual === null ? monthly : String(annual) } : {}), employeeId: row.employee._id };
  const amountGiven = simple ? Boolean(String(monthly).trim()) : Boolean(form.annualCtc);

  const doPreview = async () => {
    setBusy(true);
    setNotice(null);
    try {
      setPreview((await payrollApi.previewSalary(body)).breakdown);
    } catch (error) {
      setPreview(null);
      setNotice(errorNotice(error));
    } finally {
      setBusy(false);
    }
  };

  const save = async (event) => {
    event.preventDefault();
    setBusy(true);
    setNotice(null);
    try {
      const out = await payrollApi.assignSalary(body);
      onDone(out.message);
    } catch (error) {
      setNotice(errorNotice(error));
    } finally {
      setBusy(false);
    }
  };

  const reasons = current ? ["revision", "promotion", "correction"] : ["joining", "initial"];

  return (
    <form onSubmit={save} className="space-y-3 border-t border-indigo-100 bg-indigo-50/40 p-4">
      <div className="flex items-center justify-between">
        <h3 className="font-bold text-slate-800">
          {current ? "Revise salary" : "Assign salary"}: {row.employee.name}
        </h3>
        <button type="button" onClick={onCancel} aria-label="Close" className="rounded p-1 hover:bg-white">
          <X size={16} />
        </button>
      </div>
      <Notice notice={notice} onClose={() => setNotice(null)} />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Field label="Salary structure">
          <select value={form.templateId} onChange={(e) => setForm({ ...form, templateId: e.target.value })} required className={inputClass}>
            {templates.map((t) => (
              <option key={t._id} value={t._id}>
                {t.name}
                {t.isDefault ? " (default)" : ""}
              </option>
            ))}
          </select>
        </Field>
        {simple ? (
          <Field label="Monthly salary (₹)" hint={annual ? `Saved as ${money(Math.round(annual * 100))} a year.` : "The fixed amount paid each month."}>
            <input value={form.monthly} onChange={(e) => { setForm({ ...form, monthly: e.target.value }); setPreview(null); }} inputMode="decimal" required className={inputClass} />
          </Field>
        ) : (
          <Field label="Annual CTC (₹)">
            <input value={form.annualCtc} onChange={(e) => setForm({ ...form, annualCtc: e.target.value })} inputMode="decimal" required className={inputClass} />
          </Field>
        )}
        <Field label="Effective from" hint={current ? `The current salary closes the day before.` : ""}>
          <input type="date" value={form.effectiveFrom} onChange={(e) => setForm({ ...form, effectiveFrom: e.target.value })} required className={inputClass} />
        </Field>
        <Field label="Reason">
          <select value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} className={inputClass}>
            {reasons.map((key) => (
              <option key={key} value={key}>
                {ASSIGNMENT_REASONS[key]}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <Field label="Note (optional)">
        <input value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} maxLength={500} className={inputClass} />
      </Field>
      <Breakdown breakdown={preview} simple={simple} />
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={busy || !form.templateId || !amountGiven} onClick={doPreview} className={buttonClass.secondary}>
          Preview
        </button>
        <button type="submit" disabled={busy || !preview} title={preview ? "" : "Preview first"} className={buttonClass.primary}>
          {busy ? "Saving..." : "Save salary"}
        </button>
      </div>
    </form>
  );
}

function HistoryPanel({ employee, onClose }) {
  const [data, setData] = useState(null);
  const [notice, setNotice] = useState(null);
  useEffect(() => {
    payrollApi
      .salaryHistory(employee._id)
      .then(setData)
      .catch((error) => setNotice(errorNotice(error)));
  }, [employee._id]);
  return (
    <div className="space-y-2 border-t border-slate-100 bg-slate-50/60 p-4">
      <div className="flex items-center justify-between">
        <h3 className="font-bold text-slate-800">Salary history: {employee.name}</h3>
        <button type="button" onClick={onClose} aria-label="Close" className="rounded p-1 hover:bg-white">
          <X size={16} />
        </button>
      </div>
      <Notice notice={notice} />
      {!data ? (
        <Loading />
      ) : data.assignments.length === 0 ? (
        <Empty title="No salary records." />
      ) : (
        <ul className="space-y-2 text-sm">
          {data.assignments.map((a) => (
            <li key={a._id} className="rounded-xl border border-slate-200 bg-white p-3">
              <p className="font-semibold text-slate-800">
                {a.effectiveFrom} → {a.effectiveTo || "now"} · {ASSIGNMENT_REASONS[a.reason] || a.reason}
              </p>
              <p className="text-slate-600">
                CTC {money(a.annualCtc)} · gross {money(a.gross)} / month · est. net {money(a.estimatedNet)} · {a.templateName}
              </p>
              <p className="text-xs text-slate-500">
                {a.createdBy?.name ? `By ${a.createdBy.name}` : ""} {a.note ? `· ${a.note}` : ""}
              </p>
              {(a.history || []).length > 0 && (
                <p className="mt-1 text-xs text-slate-400">
                  {a.history.map((h) => `${h.action.replace(/_/g, " ")} by ${h.by?.name || "someone"} ${dateTime(h.at)}`).join(" · ")}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Proposals({ companyId, canManage, onChanged }) {
  const { data, error, reload: load } = useApi(useCallback(() => payrollApi.proposals(companyId), [companyId]));
  const proposals = data?.proposals || null;
  const [notice, setNotice] = useState(null);
  const [busy, setBusy] = useState("");
  const [rejecting, setRejecting] = useState(null); // proposal id with the reject note open
  const [rejectNote, setRejectNote] = useState("");

  const decide = async (id, call) => {
    setBusy(id);
    setNotice(null);
    try {
      const out = await call();
      setNotice({ kind: "success", text: out.message });
      load();
      onChanged();
    } catch (error) {
      setNotice(errorNotice(error));
    } finally {
      setBusy("");
    }
  };

  if (!proposals?.length && !notice && !error) return null;
  return (
    <Card title="Proposed salaries" subtitle="Worked out from the old salary records by the proposal script. Nothing is created until you confirm.">
      <div className="p-4">
        <Notice notice={notice || (error ? errorNotice(error) : null)} onClose={() => setNotice(null)} />
      </div>
      <ul className="divide-y divide-slate-100 text-sm">
        {(proposals || []).map((p) => (
          <li key={p._id} className="flex flex-col gap-2 px-4 py-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="font-semibold text-slate-800">
                {p.employee?.employeeId} {[p.employee?.personal?.firstName, p.employee?.personal?.lastName].filter(Boolean).join(" ") || p.employee?.user?.name}
              </p>
              <p className="text-xs text-slate-500">
                CTC {money(p.annualCtc)} from {p.effectiveFrom} · {p.template?.name || "default structure"} · {p.sourceNote || p.source.replace(/_/g, " ")}
              </p>
            </div>
            {canManage && rejecting === p._id && (
              <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
                <label className="block text-xs">
                  <span className="mb-1 block font-semibold text-slate-700">Why reject it? (optional)</span>
                  <input value={rejectNote} onChange={(e) => setRejectNote(e.target.value)} maxLength={500} className={inputClass} />
                </label>
                <div className="flex gap-2">
                  <button type="button" disabled={Boolean(busy)} onClick={() => { setRejecting(null); decide(p._id, () => payrollApi.rejectProposal(p._id, { note: rejectNote })); }} className={buttonClass.small}>
                    Reject proposal
                  </button>
                  <button type="button" disabled={Boolean(busy)} onClick={() => setRejecting(null)} className={buttonClass.small}>
                    Cancel
                  </button>
                </div>
              </div>
            )}
            {canManage && rejecting !== p._id && (
              <div className="flex gap-2">
                <button type="button" disabled={Boolean(busy)} onClick={() => decide(p._id, () => payrollApi.confirmProposal(p._id, {}))} className={buttonClass.small}>
                  Confirm
                </button>
                <button
                  type="button"
                  disabled={Boolean(busy)}
                  onClick={() => {
                    setRejectNote("");
                    setRejecting(p._id);
                  }}
                  className={buttonClass.small}
                >
                  Reject
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </Card>
  );
}

// Why the list is empty: no active employees here, and how many active
// employees have no company at all (counts only), with what to do.
function SalariesEmpty(props) {
  const { title, lines } = salariesEmptyText(props);
  return (
    <div className="p-10 text-center" role="status">
      <p className="font-semibold text-slate-700">{title}</p>
      {lines.map((line) => (
        <p key={line} className="mt-1 text-sm text-slate-500">
          {line}
        </p>
      ))}
    </div>
  );
}

export default function SalariesTab({ companyId, user }) {
  const { data, error, loading, reload: load } = useApi(
    useCallback(
      () => Promise.all([payrollApi.roster(companyId), payrollApi.templates(companyId)]).then(([roster, list]) => ({ mode: roster.mode || "statutory", rows: roster.rows || [], withoutCompany: roster.withoutCompany, templates: (list.templates || []).filter((t) => t.active) })),
      [companyId]
    )
  );
  const rows = useMemo(() => data?.rows || [], [data]);
  const templates = data?.templates || [];
  const [notice, setNotice] = useState(null);
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState(null);
  const [historyOf, setHistoryOf] = useState(null);
  const canManage = has(user, "salary.manage");

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return q ? rows.filter((row) => `${row.employee.name} ${row.employee.employeeId} ${row.employee.department || ""}`.toLowerCase().includes(q)) : rows;
  }, [rows, search]);

  const withoutSalary = rows.filter((row) => !row.current).length;

  return (
    <div className="space-y-4">
      <Notice notice={notice} onClose={() => setNotice(null)} />
      {error && <Notice notice={errorNotice(error, "Unable to load salaries.")} />}
      <Proposals companyId={companyId} canManage={canManage} onChanged={load} />
      <Card
        title="Salaries"
        subtitle={`${data?.mode === "simple" ? "Simple payroll: enter each person's monthly salary; it is kept as 12 times that a year." : "Annual CTC is the single source: monthly gross and the estimated net are worked out from it."}${withoutSalary ? ` ${withoutSalary} employee(s) have no salary yet.` : ""}`}
        actions={
          <div className="relative">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search employee" className={`${inputClass} pl-9`} />
          </div>
        }
      >
        {loading && !data ? (
          <Loading />
        ) : shown.length === 0 ? (
          <SalariesEmpty rows={rows.length} searching={Boolean(search.trim())} withoutCompany={data?.withoutCompany} />
        ) : (
          <div className={tableClass.wrap}>
            <table className={`${tableClass.table} min-w-[820px]`}>
              <thead className={tableClass.head}>
                <tr>
                  <th className={tableClass.th}>Employee</th>
                  <th className={`${tableClass.th} text-right`}>{data?.mode === "simple" ? "Monthly salary" : "Annual CTC"}</th>
                  <th className={`${tableClass.th} text-right`}>Monthly gross</th>
                  <th className={`${tableClass.th} text-right`}>Est. net</th>
                  <th className={tableClass.th}>Since</th>
                  <th className={`${tableClass.th} text-right`}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((row) => {
                  const id = String(row.employee._id);
                  return (
                    <tr key={id} className={tableClass.row}>
                      <td className={tableClass.td} colSpan={editing === id || historyOf === id ? 6 : 1}>
                        <p className="font-semibold text-slate-800">{row.employee.name}</p>
                        <p className="text-xs text-slate-500">
                          {row.employee.employeeId} {row.employee.designation ? `· ${row.employee.designation}` : ""}
                          {row.proposalPending && <Badge tone="bg-amber-50 text-amber-700">proposal waiting</Badge>}
                          {row.upcoming && <span className="ml-2 text-indigo-600">revision from {row.upcoming.effectiveFrom}</span>}
                        </p>
                        {editing === id && (
                          <AssignForm
                            row={row}
                            templates={templates}
                            simple={data?.mode === "simple"}
                            onCancel={() => setEditing(null)}
                            onDone={(message) => {
                              setEditing(null);
                              setNotice({ kind: "success", text: message });
                              load();
                            }}
                          />
                        )}
                        {historyOf === id && <HistoryPanel employee={row.employee} onClose={() => setHistoryOf(null)} />}
                      </td>
                      {editing !== id && historyOf !== id && (
                        <>
                          <td className={`${tableClass.td} text-right`}>{row.current ? money(data?.mode === "simple" ? Math.round(row.current.annualCtc / 12) : row.current.annualCtc) : <span className="text-slate-400">None</span>}</td>
                          <td className={`${tableClass.td} text-right`}>{row.current ? money(row.current.gross) : "—"}</td>
                          <td className={`${tableClass.td} text-right`}>{row.current ? money(row.current.estimatedNet) : "—"}</td>
                          <td className={tableClass.td}>{row.current?.effectiveFrom || "—"}</td>
                          <td className={`${tableClass.td} text-right`}>
                            <div className="flex justify-end gap-1.5">
                              <button type="button" onClick={() => setHistoryOf(id)} className={buttonClass.small}>
                                <History size={13} /> History
                              </button>
                              {canManage && (
                                <button type="button" disabled={!templates.length} title={templates.length ? "" : "Add a salary structure first"} onClick={() => setEditing(id)} className={buttonClass.small}>
                                  <Pencil size={13} /> {row.current ? "Revise" : "Assign"}
                                </button>
                              )}
                            </div>
                          </td>
                        </>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
