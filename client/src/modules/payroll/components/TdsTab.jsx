// TDS per employee for a month: enter, import a CSV (all lines or none) or
// copy the labelled estimate. Refused once the month's run is approved.
import { useCallback, useState } from "react";
import { Upload } from "lucide-react";

import { payrollApi } from "../payrollApi";
import { useApi } from "../useApi";
import { currentMonth, money, monthLabel, previousMonth, rupeesInput } from "../payrollFormat";
import { Card, Empty, Field, Loading, Notice } from "../payrollUi";
import { buttonClass, errorNotice, inputClass, tableClass } from "../payrollStyles";

export default function TdsTab({ companyId }) {
  const [month, setMonth] = useState(previousMonth());
  const { data, error, loading, reload } = useApi(useCallback(() => payrollApi.tds(companyId, month), [companyId, month]));
  const [notice, setNotice] = useState(null);
  const [drafts, setDrafts] = useState({});
  const [busy, setBusy] = useState("");
  const [csv, setCsv] = useState("");

  // Typed values; otherwise what is saved.
  const draftOf = (row) => drafts[String(row.employee._id)] ?? (row.tds ? rupeesInput(row.tds.amount) : "");

  const run = async (key, call) => {
    setBusy(key);
    setNotice(null);
    try {
      const out = await call();
      setNotice({ kind: "success", text: out.message });
      setDrafts({});
      reload();
    } catch (error) {
      setNotice(errorNotice(error));
    } finally {
      setBusy("");
    }
  };

  const readFile = (file) => {
    if (!file) return;
    if (file.size > 90 * 1024) {
      setNotice({ kind: "error", text: "The file is too large (90 KB at most). Split it into smaller files." });
      return;
    }
    file.text().then(setCsv);
  };

  const closed = ["approved", "locked"].includes(data?.runStatus);

  return (
    <div className="space-y-4">
      <div className="sm:w-56">
        <Field label="Month">
          <input
            type="month"
            value={month}
            max={currentMonth()}
            onChange={(e) => {
              setDrafts({});
              setMonth(e.target.value);
            }}
            className={inputClass}
          />
        </Field>
      </div>
      <Notice notice={notice} onClose={() => setNotice(null)} />
      {error && <Notice notice={errorNotice(error, "Unable to load TDS.")} />}
      {closed && <Notice notice={{ kind: "info", text: `Payroll for ${monthLabel(month)} is ${data.runStatus}: TDS can't change. Add an adjustment line in the next run instead.` }} />}

      <Card title={`TDS for ${monthLabel(month)}`} subtitle="Payroll doesn't compute income tax. Enter or import each employee's TDS; the estimate is only a starting point.">
        {loading ? (
          <Loading />
        ) : !data?.rows?.length ? (
          <Empty title="No employees paid this month." />
        ) : (
          <div className={tableClass.wrap}>
            <table className={`${tableClass.table} min-w-[760px]`}>
              <thead className={tableClass.head}>
                <tr>
                  <th className={tableClass.th}>Employee</th>
                  <th className={tableClass.th}>TDS (₹)</th>
                  <th className={tableClass.th}>Estimate</th>
                  <th className={tableClass.th}>Source</th>
                </tr>
              </thead>
              <tbody>
                {data.rows.map((row) => {
                  const id = String(row.employee._id);
                  return (
                    <tr key={id} className={tableClass.row}>
                      <td className={tableClass.td}>
                        <p className="font-semibold text-slate-800">{row.employee.name}</p>
                        <p className="text-xs text-slate-500">{row.employee.employeeId}</p>
                      </td>
                      <td className={tableClass.td}>
                        <div className="flex gap-2">
                          <input value={draftOf(row)} disabled={closed} onChange={(e) => setDrafts({ ...drafts, [id]: e.target.value })} inputMode="decimal" className={`${inputClass} w-32`} aria-label={`TDS for ${row.employee.name}`} />
                          <button
                            type="button"
                            disabled={closed || Boolean(busy) || draftOf(row) === ""}
                            onClick={() => run(`set-${id}`, () => payrollApi.setTds(id, { companyId, month, amount: draftOf(row) }))}
                            className={buttonClass.small}
                          >
                            Save
                          </button>
                        </div>
                      </td>
                      <td className={tableClass.td}>
                        {row.estimate ? (
                          <>
                            <span className="font-medium">{money(row.estimate.monthly)}</span>
                            <span className="ml-1 text-xs text-amber-700">(estimate)</span>
                            <button type="button" disabled={closed || Boolean(busy)} onClick={() => run(`est-${id}`, () => payrollApi.useEstimate(id, { companyId, month }))} className={`${buttonClass.small} ml-2`}>
                              Use estimate
                            </button>
                          </>
                        ) : (
                          <span className="text-xs text-slate-400">{row.hasSalary ? "No TDS rule" : "No salary this month"}</span>
                        )}
                      </td>
                      <td className={tableClass.td}>{row.tds ? <span className="text-xs text-slate-600">{row.tds.source}</span> : <span className="text-xs text-slate-400">Not set</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {data?.rows?.find((row) => row.estimate) && <p className="px-4 py-3 text-xs text-amber-700">{data.rows.find((row) => row.estimate).estimate.label}</p>}
      </Card>

      <Card title="Import a CSV" subtitle="Header: employeeId,amount,note. Every line must be right, or nothing is imported.">
        <div className="space-y-3 p-4">
          <input type="file" accept=".csv,text/csv" disabled={closed} onChange={(e) => readFile(e.target.files?.[0])} className="text-sm" />
          <textarea value={csv} onChange={(e) => setCsv(e.target.value)} disabled={closed} rows={5} placeholder={"employeeId,amount,note\nEMP001,2500,Q3 projection"} className={`${inputClass} font-mono`} />
          <button type="button" disabled={closed || !csv.trim() || Boolean(busy)} onClick={() => run("import", () => payrollApi.importTds({ companyId, month, csv }))} className={buttonClass.primary}>
            <Upload size={14} /> Import
          </button>
        </div>
      </Card>
    </div>
  );
}
