// Payroll runs of a company: one per month. Start a run, open one.
import { useCallback, useState } from "react";
import { Plus } from "lucide-react";

import { payrollApi } from "../payrollApi";
import { RUN_STATUS, currentMonth, has, monthLabel, money, previousMonth } from "../payrollFormat";
import { Badge, Card, Empty, Field, Loading, Notice } from "../payrollUi";
import { buttonClass, errorNotice, inputClass, tableClass } from "../payrollStyles";
import RunDetail from "./RunDetail";
import { useApi } from "../useApi";

export default function RunsTab({ companyId, user, initialRunId }) {
  const [notice, setNotice] = useState(null);
  const [month, setMonth] = useState(previousMonth());
  const [busy, setBusy] = useState(false);
  const [openRun, setOpenRun] = useState(initialRunId || null);

  const { data, error, loading, reload } = useApi(useCallback(() => payrollApi.runs(companyId), [companyId]));
  const runs = data?.runs || [];

  const create = async (event) => {
    event.preventDefault();
    setBusy(true);
    setNotice(null);
    try {
      const out = await payrollApi.createRun({ companyId, month });
      setOpenRun(out.run._id);
      reload();
    } catch (error) {
      setNotice(errorNotice(error));
    } finally {
      setBusy(false);
    }
  };

  if (openRun) {
    return (
      <RunDetail
        runId={openRun}
        user={user}
        onBack={() => {
          setOpenRun(null);
          reload();
        }}
      />
    );
  }

  return (
    <div className="space-y-4">
      <Notice notice={notice} onClose={() => setNotice(null)} />
      {error && <Notice notice={errorNotice(error, "Unable to load payroll runs.")} />}
      {has(user, "payroll.manage") && (
        <Card title="Start a payroll run" subtitle="One run per company and month. It reads salaries, attendance and leave for that month.">
          <form onSubmit={create} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-end">
            <div className="sm:w-56">
              <Field label="Month">
                <input type="month" value={month} max={currentMonth()} onChange={(e) => setMonth(e.target.value)} required className={inputClass} />
              </Field>
            </div>
            <button type="submit" disabled={busy || !month} className={buttonClass.primary}>
              <Plus size={15} /> {busy ? "Starting..." : "Start run"}
            </button>
          </form>
        </Card>
      )}

      <Card title="Runs">
        {loading ? (
          <Loading />
        ) : runs.length === 0 ? (
          <Empty title="No payroll runs yet." text={has(user, "payroll.manage") ? "Start one above." : "Someone with payroll.manage starts them."} />
        ) : (
          <div className={tableClass.wrap}>
            <table className={`${tableClass.table} min-w-[640px]`}>
              <thead className={tableClass.head}>
                <tr>
                  <th className={tableClass.th}>Month</th>
                  <th className={tableClass.th}>Status</th>
                  <th className={tableClass.th}>Employees</th>
                  <th className={`${tableClass.th} text-right`}>Net pay</th>
                  <th className={tableClass.th}>Approved by</th>
                </tr>
              </thead>
              <tbody>
                {runs.map((run) => {
                  const status = RUN_STATUS[run.status] || RUN_STATUS.draft;
                  return (
                    <tr key={run._id} className={`${tableClass.row} cursor-pointer hover:bg-slate-50`} onClick={() => setOpenRun(run._id)}>
                      <td className={`${tableClass.td} font-semibold text-slate-800`}>{monthLabel(run.month)}</td>
                      <td className={tableClass.td}>
                        <Badge tone={status.tone}>{status.label}</Badge>
                        {run.totals?.blocking > 0 && <span className="ml-2 text-xs text-red-600">{run.totals.blocking} blocking</span>}
                      </td>
                      <td className={tableClass.td}>{run.totals?.employees ?? "—"}</td>
                      <td className={`${tableClass.td} text-right`}>{run.calculatedAt ? money(run.totals?.net) : "—"}</td>
                      <td className={tableClass.td}>{run.approvedBy?.name || "—"}</td>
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
