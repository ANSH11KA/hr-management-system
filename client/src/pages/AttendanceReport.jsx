import { useEffect, useState } from "react";
import { Download, FileSpreadsheet } from "lucide-react";

import api, { errMsg } from "../api";
import { useAuth } from "../hooks/useAuth";
import Alert from "../components/shared/Alert";
import { listCompanies } from "../modules/organization/services/organizationService";
import { blobErrorMessage, downloadFromApi } from "../utils/download";

// Monthly attendance report: totals per employee, the day-by-day codes
// (muster roll) on request, and a CSV export. Scope comes from the
// server: everyone (attendance.org.read) or the user's reports
// (attendance.team.read). Server: attendance/services/attendanceReport.js.

const TZ = "Asia/Kolkata";
const thisMonth = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit" }).format(new Date()).slice(0, 7);

// Same order and labels as the server's TOTAL_COLUMNS.
const TOTALS = [
  ["workingDays", "Working days"],
  ["present", "Present"],
  ["halfDay", "Half day"],
  ["absent", "Absent"],
  ["leave", "Leave"],
  ["halfDayLeave", "Half-day leave"],
  ["weeklyOffs", "Weekly offs"],
  ["holidays", "Holidays"],
  ["workedOnOffDay", "Worked on off day"],
  ["late", "Late"],
  ["earlyDeparture", "Early departure"],
  ["missedPunch", "Missed punch"],
  ["workedHours", "Worked hours"],
];

const CODE_TONES = {
  P: "text-emerald-700",
  HD: "text-amber-700",
  A: "text-rose-700 font-bold",
  L: "text-sky-700",
  HL: "text-sky-700",
  WO: "text-slate-400",
  H: "text-violet-600",
};
const codeTone = (code) => CODE_TONES[code.replace("*", "")] || "text-slate-600";

const LEGEND = "P present · HD half day · A absent · L leave · HL half-day leave, rest absent · WO weekly off · H holiday · * worked that day";

export default function AttendanceReport() {
  const { user } = useAuth();
  const orgWide = (user?.permissions || []).includes("attendance.org.read");

  const [filters, setFilters] = useState({ month: thisMonth(), company: "", department: "" });
  const [companies, setCompanies] = useState([]);
  const [report, setReport] = useState(null);
  const [showDays, setShowDays] = useState(false);
  const [msg, setMsg] = useState(null);
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    if (!orgWide) return;
    listCompanies("active")
      .then((response) => setCompanies(response?.companies || []))
      .catch(() => setCompanies([]));
  }, [orgWide]);

  const params = () => {
    const values = { month: filters.month };
    if (filters.company) values.company = filters.company;
    if (filters.department.trim()) values.department = filters.department.trim();
    return values;
  };

  const load = async (event) => {
    event?.preventDefault();
    setLoading(true);
    setMsg(null);
    try {
      const { data } = await api.get("/attendance/reports/monthly", { params: params() });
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
      await downloadFromApi("/attendance/reports/monthly", {
        params: { ...params(), format: "csv" },
        fallbackName: `attendance-${filters.month}.csv`,
      });
    } catch (error) {
      setMsg({ type: "error", text: (await blobErrorMessage(error)) || errMsg(error) });
    } finally {
      setExporting(false);
    }
  };

  const set = (name) => (event) => setFilters((current) => ({ ...current, [name]: event.target.value }));

  return (
    <div className="mx-auto max-w-7xl space-y-6 pb-8">
      <div>
        <div className="mb-2 flex items-center gap-2 text-indigo-600">
          <FileSpreadsheet size={18} aria-hidden="true" />
          <span className="text-xs font-bold uppercase tracking-[0.16em]">Attendance</span>
        </div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">Monthly attendance report</h1>
        <p className="mt-1 text-sm text-slate-500">
          {orgWide ? "Everyone employed during the month." : "Your direct and indirect reports."} Days are counted up to
          today; working days follow each employee's weekly offs and holidays.
        </p>
      </div>

      <form onSubmit={load} className="card flex flex-wrap items-end gap-3 p-4">
        <label className="flex flex-col gap-1 text-sm font-medium text-slate-700">
          Month
          <input type="month" className="field-control h-10" value={filters.month} max={thisMonth()} onChange={set("month")} required />
        </label>
        {orgWide && (
          <label className="flex flex-col gap-1 text-sm font-medium text-slate-700">
            Company
            <select className="field-control h-10 min-w-[12rem]" value={filters.company} onChange={set("company")}>
              <option value="">All companies</option>
              {companies.map((company) => (
                <option key={company._id} value={company._id}>
                  {company.name || "Unnamed company"}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="flex flex-col gap-1 text-sm font-medium text-slate-700">
          Department
          <input className="field-control h-10" placeholder="All departments" value={filters.department} onChange={set("department")} />
        </label>
        <button type="submit" className="btn-primary h-10" disabled={loading || !filters.month}>
          {loading ? "Loading…" : "Show report"}
        </button>
        <button type="button" className="btn-secondary h-10" onClick={exportCsv} disabled={exporting || !filters.month}>
          <Download size={16} aria-hidden="true" /> {exporting ? "Exporting…" : "Export CSV"}
        </button>
      </form>

      <Alert msg={msg} />

      {report && (
        <section className="card p-0" aria-labelledby="report-title">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-4">
            <h2 id="report-title" className="text-base font-semibold text-slate-900">
              {report.month} · {report.rows.length} employee{report.rows.length === 1 ? "" : "s"}
            </h2>
            <label className="flex items-center gap-2 text-sm text-slate-600">
              <input type="checkbox" checked={showDays} onChange={(event) => setShowDays(event.target.checked)} />
              Show each day
            </label>
          </div>
          {showDays && <p className="px-4 pt-3 text-xs text-slate-500">{LEGEND}</p>}
          {report.rows.length === 0 ? (
            <p className="p-6 text-sm text-slate-500">No employees match.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-full text-sm">
                <thead className="bg-slate-50 text-left text-xs font-semibold text-slate-500">
                  <tr>
                    <th scope="col" className="sticky left-0 bg-slate-50 px-3 py-2">
                      Employee
                    </th>
                    {showDays &&
                      report.dates.map((date) => (
                        <th key={date} scope="col" className="px-1.5 py-2 text-center">
                          {date.slice(8)}
                        </th>
                      ))}
                    {TOTALS.map(([key, label]) => (
                      <th key={key} scope="col" className="whitespace-nowrap px-3 py-2 text-right">
                        {label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {report.rows.map((row) => (
                    <tr key={row.employee._id}>
                      <th scope="row" className="sticky left-0 bg-white px-3 py-2 text-left font-medium text-slate-800">
                        {row.employee.name}
                        <span className="block text-xs font-normal text-slate-400">
                          {[row.employee.employeeId, row.employee.department].filter(Boolean).join(" · ")}
                        </span>
                      </th>
                      {showDays &&
                        report.dates.map((date) => (
                          <td key={date} className={`px-1.5 py-2 text-center text-xs ${codeTone(row.days[date] || "")}`}>
                            {row.days[date] || ""}
                          </td>
                        ))}
                      {TOTALS.map(([key]) => (
                        <td key={key} className="px-3 py-2 text-right tabular-nums text-slate-700">
                          {row.totals[key]}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
                <tfoot className="bg-slate-50 font-semibold text-slate-800">
                  <tr>
                    <th scope="row" className="sticky left-0 bg-slate-50 px-3 py-2 text-left">
                      Total
                    </th>
                    {showDays && report.dates.map((date) => <td key={date} />)}
                    {TOTALS.map(([key]) => (
                      <td key={key} className="px-3 py-2 text-right tabular-nums">
                        {report.totals[key]}
                      </td>
                    ))}
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
