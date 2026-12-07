// One employee in a run: payslip lines, one-off lines (add / remove while
// the run is open), carry-overs, TDS and the payslip PDF.
import { useCallback, useState } from "react";
import { Download, Plus, Trash2, X } from "lucide-react";

import { payrollApi, downloads } from "../payrollApi";
import { useApi } from "../useApi";
import { ONE_OFF_KINDS, money } from "../payrollFormat";
import { Field, Loading, Notice } from "../payrollUi";
import { buttonClass, errorNotice, inputClass } from "../payrollStyles";

function Lines({ title, lines, total, totalLabel }) {
  return (
    <div>
      <h4 className="mb-1 text-xs font-bold uppercase tracking-wide text-slate-500">{title}</h4>
      <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 text-sm">
        {lines.length === 0 && <li className="px-3 py-2 text-slate-400">None</li>}
        {lines.map((line, index) => (
          <li key={`${line.code}-${index}`} className="flex justify-between gap-3 px-3 py-1.5">
            <span className="text-slate-700">{line.name}</span>
            <span className="whitespace-nowrap font-medium">{money(line.amount)}</span>
          </li>
        ))}
        {totalLabel && (
          <li className="flex justify-between bg-slate-50 px-3 py-1.5 font-semibold">
            <span>{totalLabel}</span>
            <span>{money(total)}</span>
          </li>
        )}
      </ul>
    </div>
  );
}

const emptyLine = { kind: "adjustment", amount: "", reason: "" };

export default function EntryPanel({ runId, entryId, editable, canDownload, onClose, onChanged }) {
  const { data, error } = useApi(useCallback(() => payrollApi.entry(runId, entryId), [runId, entryId]));
  const [changed, setEntry] = useState(null);
  const entry = changed || data?.entry || null;
  const [notice, setNotice] = useState(null);
  const [line, setLine] = useState(emptyLine);
  const [busy, setBusy] = useState(false);

  const change = async (call) => {
    setBusy(true);
    setNotice(null);
    try {
      const out = await call();
      setEntry(out.entry);
      setNotice({ kind: "success", text: out.message });
      onChanged?.();
      return true;
    } catch (error) {
      setNotice(errorNotice(error));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const addLine = async (event) => {
    event.preventDefault();
    if (await change(() => payrollApi.addOneOff(runId, entryId, { kind: line.kind, amount: line.amount.trim(), reason: line.reason.trim() }))) setLine(emptyLine);
  };

  const result = entry?.result || {};
  const snap = entry?.employeeSnapshot || {};

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/30" role="dialog" aria-modal="true" aria-label="Employee pay">
      <div className="h-full w-full max-w-xl overflow-y-auto bg-white p-5 shadow-xl">
        <div className="mb-4 flex items-start justify-between gap-3">
          <div>
            <h3 className="text-lg font-bold text-slate-800">{snap.name || "Employee"}</h3>
            <p className="text-xs text-slate-500">
              {snap.employeeId} {snap.designation ? `· ${snap.designation}` : ""} {snap.state ? `· ${snap.state}` : ""}
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100">
            <X size={18} />
          </button>
        </div>

        <div className="space-y-4">
          <Notice notice={notice} onClose={() => setNotice(null)} />
          {!entry ? (
            error ? <Notice notice={errorNotice(error, "Unable to load this employee's pay.")} /> : <Loading />
          ) : (
            <>
              {result.days && (
                <div className="grid grid-cols-4 gap-2 text-center text-xs">
                  {[
                    ["Working", result.days.working],
                    ["Paid", result.days.paid],
                    ["Leave", result.days.leave],
                    ["LOP", result.days.lop],
                  ].map(([label, value]) => (
                    <div key={label} className="rounded-xl bg-slate-50 p-2">
                      <p className="text-slate-500">{label} days</p>
                      <p className="text-base font-bold text-slate-800">{value ?? "—"}</p>
                    </div>
                  ))}
                </div>
              )}

              {(result.flags || []).length > 0 && (
                <ul className="space-y-1 text-xs">
                  {result.flags.map((flag) => (
                    <li key={flag.code} className={flag.level === "blocking" ? "text-red-700" : "text-amber-700"}>
                      {flag.level === "blocking" ? "Blocking: " : "Warning: "}
                      {flag.message}
                    </li>
                  ))}
                </ul>
              )}

              <Lines title="Earnings" lines={result.earnings || []} total={result.gross} totalLabel="Gross" />
              <Lines title="Deductions" lines={result.deductions || []} total={result.totalDeductions} totalLabel="Total deductions" />
              <div className="flex justify-between rounded-xl bg-green-50 px-3 py-2 font-bold text-green-800">
                <span>Net pay</span>
                <span>{money(result.net)}</span>
              </div>
              <Lines title="Employer contributions (not in net pay)" lines={result.employer || []} total={result.employerTotal} totalLabel="Employer total" />

              {(entry.carryOvers || []).length > 0 && (
                <div>
                  <h4 className="mb-1 text-xs font-bold uppercase tracking-wide text-slate-500">Carried from locked months</h4>
                  <ul className="space-y-1 text-sm">
                    {entry.carryOvers.map((item, index) => (
                      <li key={index} className="flex justify-between gap-3">
                        <span className="text-slate-700">{item.label}</span>
                        <span className="whitespace-nowrap font-medium">{money(item.amount)}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <div>
                <h4 className="mb-1 text-xs font-bold uppercase tracking-wide text-slate-500">One-off lines</h4>
                <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 text-sm">
                  {(entry.oneOffs || []).length === 0 && <li className="px-3 py-2 text-slate-400">None</li>}
                  {(entry.oneOffs || []).map((item) => (
                    <li key={item._id} className="flex items-start justify-between gap-3 px-3 py-1.5">
                      <div>
                        <p className="text-slate-700">
                          {ONE_OFF_KINDS.find(([k]) => k === item.kind)?.[1] || item.kind}: {money(item.amount)}
                        </p>
                        <p className="text-xs text-slate-500">
                          {item.reason} {item.by?.name ? `· ${item.by.name}` : ""}
                        </p>
                      </div>
                      {editable && (
                        <button type="button" disabled={busy} aria-label="Remove line" onClick={() => window.confirm("Remove this line?") && change(() => payrollApi.removeOneOff(runId, entryId, item._id))} className="rounded p-1 text-red-600 hover:bg-red-50">
                          <Trash2 size={14} />
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
                {editable && (
                  <form onSubmit={addLine} className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
                    <Field label="Type">
                      <select value={line.kind} onChange={(e) => setLine({ ...line, kind: e.target.value })} className={inputClass}>
                        {ONE_OFF_KINDS.map(([key, label]) => (
                          <option key={key} value={key}>
                            {label}
                          </option>
                        ))}
                      </select>
                    </Field>
                    <Field label="Amount (₹)">
                      <input value={line.amount} onChange={(e) => setLine({ ...line, amount: e.target.value })} inputMode="decimal" required className={inputClass} placeholder={line.kind === "adjustment" ? "-500 or 500" : "500"} />
                    </Field>
                    <Field label="Reason">
                      <input value={line.reason} onChange={(e) => setLine({ ...line, reason: e.target.value })} required maxLength={200} className={inputClass} />
                    </Field>
                    <div className="sm:col-span-3">
                      <button type="submit" disabled={busy} className={buttonClass.secondary}>
                        <Plus size={14} /> Add line
                      </button>
                    </div>
                  </form>
                )}
              </div>

              <p className="text-xs text-slate-500">TDS this month: {money(entry.tds || 0)} (set it in the TDS tab).</p>

              {canDownload && (
                <button
                  type="button"
                  onClick={() => downloads.payslip(entryId).catch((error) => setNotice({ kind: "error", text: error.message }))}
                  className={buttonClass.secondary}
                >
                  <Download size={14} /> Payslip PDF{entry.published ? "" : " (not final)"}
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
