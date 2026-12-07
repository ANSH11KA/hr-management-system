import { useState } from "react";
import { CalendarDays, Download } from "lucide-react";

import api, { errMsg } from "../api";
import { useAuth } from "../hooks/useAuth";
import { useLeaveTypes } from "../hooks/useLeaveTypes";
import Alert from "../components/shared/Alert";
import { blobErrorMessage, downloadFromApi } from "../utils/download";

// Leave report: approved leave taken in a month or a date range, per
// employee and leave type, with totals per department, pending requests
// and a CSV export. Working days only; half days count 0.5. Scope comes
// from the server: everyone (leave.org.read) or the user's reports.
// Server: leave/services/leaveReport.js.

const TZ = "Asia/Kolkata";
const todayIso = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

// The Indian financial year (April to March) that contains `date`.
const financialYear = (date) => {
  const [year, month] = date.split("-").map(Number);
  const start = month >= 4 ? year : year - 1;
  return { from: `${start}-04-01`, to: `${start + 1}-03-31` };
};

const fmt = (value) => (value ? String(value) : "–");

export default function LeaveReport() {
  const { user } = useAuth();
  const orgWide = (user?.permissions || []).includes("leave.org.read");
  const { active: leaveTypes } = useLeaveTypes();

  const [mode, setMode] = useState("month");
  const [month, setMonth] = useState(todayIso().slice(0, 7));
  const [range, setRange] = useState(() => financialYear(todayIso()));
  const [department, setDepartment] = useState("");
  const [leaveType, setLeaveType] = useState("");
  const [report, setReport] = useState(null);
  const [msg, setMsg] = useState(null);
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState(false);

  const params = () => {
    const values = mode === "month" ? { month } : { from: range.from, to: range.to };
    if (department.trim()) values.department = department.trim();
    if (leaveType) values.leaveType = leaveType;
    return values;
  };

  const load = async (event) => {
    event?.preventDefault();
    setLoading(true);
    setMsg(null);
    try {
      const { data } = await api.get("/leave-reports/summary", { params: params() });
      setReport(data);
    } catch (error) {
      setReport(null);
      setMsg({ type: "error", text: errMsg(error) });
    } finally {
      setLoading(false);
    }
  };

  const exportCsv = async () => {
    setExporting(true);
    setMsg(null);
    try {
      await downloadFromApi("/leave-reports/summary", { params: { ...params(), format: "csv" }, fallbackName: "leave-report.csv" });
    } catch (error) {
      setMsg({ type: "error", text: (await blobErrorMessage(error)) || errMsg(error) });
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="mx-auto max-w-7xl space-y-6 pb-8">
      <div>
        <div className="mb-2 flex items-center gap-2 text-indigo-600">
          <CalendarDays size={18} aria-hidden="true" />
          <span className="text-xs font-bold uppercase tracking-[0.16em]">Leave</span>
        </div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">Leave report</h1>
        <p className="mt-1 text-sm text-slate-500">
          Approved leave taken in the period, in working days (half days count 0.5).{" "}
          {orgWide ? "Everyone with leave in the period." : "Your direct and indirect reports."} Paid and unpaid follow the
          leave type; the payroll LOP split is on the Leave Policy page.
        </p>
      </div>

      <form onSubmit={load} className="card flex flex-wrap items-end gap-3 p-4">
        <label className="flex flex-col gap-1 text-sm font-medium text-slate-700">
          Period
          <select className="field-control h-10" value={mode} onChange={(event) => setMode(event.target.value)}>
            <option value="month">A month</option>
            <option value="range">Dates (up to a year)</option>
          </select>
        </label>
        {mode === "month" ? (
          <label className="flex flex-col gap-1 text-sm font-medium text-slate-700">
            Month
            <input type="month" className="field-control h-10" value={month} onChange={(event) => setMonth(event.target.value)} required />
          </label>
        ) : (
          <>
            <label className="flex flex-col gap-1 text-sm font-medium text-slate-700">
              From
              <input type="date" className="field-control h-10" value={range.from} onChange={(event) => setRange({ ...range, from: event.target.value })} required />
            </label>
            <label className="flex flex-col gap-1 text-sm font-medium text-slate-700">
              To
              <input type="date" className="field-control h-10" value={range.to} onChange={(event) => setRange({ ...range, to: event.target.value })} required />
            </label>
            <button type="button" className="btn-secondary h-10" onClick={() => setRange(financialYear(todayIso()))}>
              This financial year
            </button>
          </>
        )}
        <label className="flex flex-col gap-1 text-sm font-medium text-slate-700">
          Leave type
          <select className="field-control h-10" value={leaveType} onChange={(event) => setLeaveType(event.target.value)}>
            <option value="">All types</option>
            {leaveTypes.map((type) => (
              <option key={type.code} value={type.code}>
                {type.name} ({type.code})
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium text-slate-700">
          Department
          <input className="field-control h-10" placeholder="All departments" value={department} onChange={(event) => setDepartment(event.target.value)} />
        </label>
        <button type="submit" className="btn-primary h-10" disabled={loading}>
          {loading ? "Loading…" : "Show report"}
        </button>
        <button type="button" className="btn-secondary h-10" onClick={exportCsv} disabled={exporting}>
          <Download size={16} aria-hidden="true" /> {exporting ? "Exporting…" : "Export CSV"}
        </button>
      </form>

      <Alert msg={msg} />

      {report && (
        <>
          <section className="card p-0" aria-labelledby="leave-report-title">
            <h2 id="leave-report-title" className="border-b border-slate-100 p-4 text-base font-semibold text-slate-900">
              {report.from} to {report.to} · {report.rows.length} employee{report.rows.length === 1 ? "" : "s"}
            </h2>
            {report.rows.length === 0 ? (
              <p className="p-6 text-sm text-slate-500">No leave in this period.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-full text-sm">
                  <thead className="bg-slate-50 text-left text-xs font-semibold text-slate-500">
                    <tr>
                      <th scope="col" className="px-3 py-2">Employee</th>
                      {report.types.map((type) => (
                        <th key={type.code} scope="col" className="whitespace-nowrap px-3 py-2 text-right" title={type.name}>
                          {type.code}
                          {!type.paid && <span className="ml-1 font-normal text-slate-400">(unpaid)</span>}
                        </th>
                      ))}
                      <th scope="col" className="px-3 py-2 text-right">Total</th>
                      <th scope="col" className="px-3 py-2 text-right">Paid</th>
                      <th scope="col" className="px-3 py-2 text-right">Unpaid</th>
                      <th scope="col" className="px-3 py-2 text-right">Pending</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {report.rows.map((row) => (
                      <tr key={row.employee._id}>
                        <th scope="row" className="px-3 py-2 text-left font-medium text-slate-800">
                          {row.employee.name}
                          <span className="block text-xs font-normal text-slate-400">
                            {[row.employee.employeeId, row.employee.department].filter(Boolean).join(" · ")}
                          </span>
                        </th>
                        {report.types.map((type) => (
                          <td key={type.code} className="px-3 py-2 text-right tabular-nums text-slate-700">
                            {fmt(row.byType[type.code])}
                          </td>
                        ))}
                        <td className="px-3 py-2 text-right font-semibold tabular-nums">{row.total}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{row.paid}</td>
                        <td className="px-3 py-2 text-right tabular-nums text-rose-700">{fmt(row.unpaid)}</td>
                        <td className="px-3 py-2 text-right tabular-nums text-amber-700">{fmt(row.pending)}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="bg-slate-50 font-semibold text-slate-800">
                    <tr>
                      <th scope="row" className="px-3 py-2 text-left">Total</th>
                      {report.types.map((type) => (
                        <td key={type.code} className="px-3 py-2 text-right tabular-nums">
                          {report.totals.byType[type.code]}
                        </td>
                      ))}
                      <td className="px-3 py-2 text-right tabular-nums">{report.totals.total}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{report.totals.paid}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{report.totals.unpaid}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{report.totals.pending}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </section>

          {report.byDepartment.length > 0 && (
            <section className="card p-0" aria-labelledby="leave-by-department-title">
              <h2 id="leave-by-department-title" className="border-b border-slate-100 p-4 text-base font-semibold text-slate-900">
                By department
              </h2>
              <div className="overflow-x-auto">
                <table className="min-w-full text-sm">
                  <thead className="bg-slate-50 text-left text-xs font-semibold text-slate-500">
                    <tr>
                      <th scope="col" className="px-3 py-2">Department</th>
                      <th scope="col" className="px-3 py-2 text-right">Employees</th>
                      {report.types.map((type) => (
                        <th key={type.code} scope="col" className="px-3 py-2 text-right">{type.code}</th>
                      ))}
                      <th scope="col" className="px-3 py-2 text-right">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {report.byDepartment.map((item) => (
                      <tr key={item.department}>
                        <th scope="row" className="px-3 py-2 text-left font-medium text-slate-800">{item.department}</th>
                        <td className="px-3 py-2 text-right tabular-nums">{item.employees}</td>
                        {report.types.map((type) => (
                          <td key={type.code} className="px-3 py-2 text-right tabular-nums text-slate-700">
                            {fmt(item.byType[type.code])}
                          </td>
                        ))}
                        <td className="px-3 py-2 text-right font-semibold tabular-nums">{item.total}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
