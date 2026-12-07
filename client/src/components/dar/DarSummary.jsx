import { useEffect, useState } from "react";
import { Download, RefreshCw } from "lucide-react";

import api, { errMsg } from "../../api";
import { blobErrorMessage, downloadFromApi } from "../../utils/download";
import { DAY_STATUS, orNoData } from "./darAccess";

const todayIst = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());

// Weekly or monthly DAR report in the user's scope, with CSV export.
// A number that can't be computed (nothing was due) shows "No data".
export default function DarSummary({ showDepartment }) {
  const [period, setPeriod] = useState("week");
  const [date, setDate] = useState(todayIst());
  const [month, setMonth] = useState(todayIst().slice(0, 7));
  const [department, setDepartment] = useState("");
  // { key, data }: the report and the query it answers.
  const [loaded, setLoaded] = useState(null);
  const [error, setError] = useState("");
  const [exporting, setExporting] = useState(false);

  const params = () => ({ ...(period === "week" ? { week: date } : { month }), ...(department.trim() ? { department: department.trim() } : {}) });
  const key = JSON.stringify(params());
  const loading = loaded?.key !== key;
  const report = loaded?.data || null;

  useEffect(() => {
    let ignore = false;
    api
      .get("/reports/summary", { params: JSON.parse(key) })
      .then((response) => {
        if (!ignore) {
          setLoaded({ key, data: response.data });
          setError("");
        }
      })
      .catch((err) => {
        if (!ignore) {
          setLoaded({ key, data: null });
          setError(errMsg(err));
        }
      });
    return () => {
      ignore = true;
    };
  }, [key]);

  const exportCsv = async () => {
    setExporting(true);
    try {
      await downloadFromApi("/reports/summary", { params: { ...params(), format: "csv" }, fallbackName: "dar-report.csv" });
    } catch (err) {
      setError((await blobErrorMessage(err)) || errMsg(err));
    } finally {
      setExporting(false);
    }
  };

  const rows = report?.rows || [];
  const days = rows[0]?.days || [];

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-end gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div>
          <label htmlFor="dar-period" className="mb-1 block text-xs font-semibold text-slate-500">
            Period
          </label>
          <select id="dar-period" value={period} onChange={(e) => setPeriod(e.target.value)} className="rounded-xl border border-slate-200 px-3 py-2 text-sm">
            <option value="week">Week</option>
            <option value="month">Month</option>
          </select>
        </div>
        {period === "week" ? (
          <div>
            <label htmlFor="dar-week" className="mb-1 block text-xs font-semibold text-slate-500">
              Any day in the week
            </label>
            <input id="dar-week" type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} className="rounded-xl border border-slate-200 px-3 py-2 text-sm" />
          </div>
        ) : (
          <div>
            <label htmlFor="dar-month" className="mb-1 block text-xs font-semibold text-slate-500">
              Month
            </label>
            <input id="dar-month" type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} className="rounded-xl border border-slate-200 px-3 py-2 text-sm" />
          </div>
        )}
        {showDepartment && (
          <div>
            <label htmlFor="dar-dept" className="mb-1 block text-xs font-semibold text-slate-500">
              Department
            </label>
            <input id="dar-dept" value={department} onChange={(e) => setDepartment(e.target.value)} placeholder="All" className="rounded-xl border border-slate-200 px-3 py-2 text-sm" />
          </div>
        )}
        <button type="button" onClick={exportCsv} disabled={exporting} className="ml-auto inline-flex items-center gap-2 rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60">
          <Download size={16} /> {exporting ? "Exporting…" : "Export CSV"}
        </button>
      </div>

      {error && <p className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}

      <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
        <table className="min-w-full text-sm">
          <caption className="px-4 py-3 text-left text-xs text-slate-500">
            {report ? `${report.from} to ${report.to}` : ""} · due = working days whose deadline has passed (no weekly offs, holidays or full-day leave)
            {loading && <RefreshCw size={12} className="ml-2 inline animate-spin" />}
          </caption>
          <thead className="bg-slate-50 text-left text-xs font-semibold text-slate-500">
            <tr>
              <th scope="col" className="px-4 py-2">Employee</th>
              {period === "week" && days.map((day) => <th key={day.date} scope="col" className="px-2 py-2 text-center">{day.date.slice(8)}</th>)}
              <th scope="col" className="px-3 py-2 text-right">Due</th>
              <th scope="col" className="px-3 py-2 text-right">Submitted</th>
              <th scope="col" className="px-3 py-2 text-right">Late</th>
              <th scope="col" className="px-3 py-2 text-right">Missing</th>
              <th scope="col" className="px-3 py-2 text-right">Approved</th>
              <th scope="col" className="px-3 py-2 text-right">To review</th>
              <th scope="col" className="px-3 py-2 text-right">Hours</th>
              <th scope="col" className="px-3 py-2 text-right">Avg h</th>
              <th scope="col" className="px-3 py-2 text-right">Rate</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((row) => (
              <tr key={row.employee._id}>
                <th scope="row" className="px-4 py-2 text-left font-semibold text-slate-800">
                  {row.employee.name}
                  <span className="block text-xs font-normal text-slate-400">
                    {row.employee.employeeId}
                    {row.employee.department ? ` · ${row.employee.department}` : ""}
                  </span>
                </th>
                {period === "week" &&
                  (row.days || []).map((day) => {
                    const meta = DAY_STATUS[day.status] || DAY_STATUS.not_expected;
                    return (
                      <td key={day.date} className="px-1 py-2 text-center">
                        <span className={`inline-block min-w-12 rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${meta.tone}`}>
                          {day.leave === "full" ? "Leave" : meta.label}
                          {day.hours ? ` ${day.hours}h` : ""}
                        </span>
                      </td>
                    );
                  })}
                <td className="px-3 py-2 text-right">{row.due}</td>
                <td className="px-3 py-2 text-right">{row.submitted}</td>
                <td className="px-3 py-2 text-right">{row.late}</td>
                <td className={`px-3 py-2 text-right ${row.missing ? "font-semibold text-rose-600" : ""}`}>{row.missing}</td>
                <td className="px-3 py-2 text-right">{row.approved}</td>
                <td className="px-3 py-2 text-right">{row.awaitingReview}</td>
                <td className="px-3 py-2 text-right">{row.hours}</td>
                <td className="px-3 py-2 text-right">{orNoData(row.averageHours)}</td>
                <td className="px-3 py-2 text-right">{orNoData(row.submissionRate, "%")}</td>
              </tr>
            ))}
            {!loading && rows.length === 0 && (
              <tr>
                <td colSpan={20} className="px-4 py-6 text-center text-sm text-slate-500">
                  Nobody in this period.
                </td>
              </tr>
            )}
          </tbody>
          {report?.totals && rows.length > 1 && (
            <tfoot className="bg-slate-50 font-semibold">
              <tr>
                <th scope="row" className="px-4 py-2 text-left">Total</th>
                {period === "week" && days.map((day) => <td key={day.date} />)}
                <td className="px-3 py-2 text-right">{report.totals.due}</td>
                <td className="px-3 py-2 text-right">{report.totals.submitted}</td>
                <td className="px-3 py-2 text-right">{report.totals.late}</td>
                <td className="px-3 py-2 text-right">{report.totals.missing}</td>
                <td className="px-3 py-2 text-right">{report.totals.approved}</td>
                <td className="px-3 py-2 text-right">{report.totals.awaitingReview}</td>
                <td className="px-3 py-2 text-right">{report.totals.hours}</td>
                <td className="px-3 py-2 text-right">{orNoData(report.totals.averageHours)}</td>
                <td className="px-3 py-2 text-right">{orNoData(report.totals.submissionRate, "%")}</td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </section>
  );
}
