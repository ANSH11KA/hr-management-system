// Performance report for a period: totals, departments compared, one row
// per employee, CSV. "No data" where nothing backs a number.
import { useEffect, useState } from "react";
import { Download, RefreshCw } from "lucide-react";
import api, { errMsg } from "../../api";
import { blobErrorMessage, downloadFromApi } from "../../utils/download";
import { STATUS_TONE, orNoData, recentPeriods } from "./perfAccess";

export default function PerformanceReport({ onOpenReview }) {
  const [cycle, setCycle] = useState("monthly");
  const [period, setPeriod] = useState(() => recentPeriods("monthly", 2)[1]);
  const [state, setState] = useState({ key: "", data: null, error: "" });
  const [downloadError, setDownloadError] = useState("");
  const loading = state.key !== period;

  useEffect(() => {
    let ignore = false;
    api
      .get("/performance/report", { params: { period } })
      .then((res) => !ignore && setState({ key: period, data: res.data, error: "" }))
      .catch((err) => !ignore && setState({ key: period, data: null, error: errMsg(err) }));
    return () => {
      ignore = true;
    };
  }, [period]);

  const download = async () => {
    setDownloadError("");
    try {
      await downloadFromApi("/performance/report", { params: { period, format: "csv" }, fallbackName: `performance-${period}.csv` });
    } catch (err) {
      setDownloadError(await blobErrorMessage(err));
    }
  };

  const data = state.data;
  const totals = data?.totals;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <label className="text-sm text-slate-600">
          Cycle
          <select
            className="mt-1 block rounded-lg border border-slate-300 px-3 py-2 text-sm"
            value={cycle}
            onChange={(e) => {
              setCycle(e.target.value);
              setPeriod(recentPeriods(e.target.value, 2)[e.target.value === "monthly" ? 1 : 0]);
            }}
          >
            <option value="monthly">Monthly</option>
            <option value="quarterly">Quarterly</option>
          </select>
        </label>
        <label className="text-sm text-slate-600">
          Period
          <select className="mt-1 block rounded-lg border border-slate-300 px-3 py-2 text-sm" value={period} onChange={(e) => setPeriod(e.target.value)}>
            {recentPeriods(cycle, 8).map((p) => (
              <option key={p}>{p}</option>
            ))}
          </select>
        </label>
        <button type="button" onClick={download} className="inline-flex items-center gap-2 rounded-lg border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700">
          <Download size={16} /> CSV
        </button>
        {loading && <RefreshCw size={16} className="animate-spin text-slate-400" />}
      </div>
      {downloadError && <p className="text-sm text-red-600">{downloadError}</p>}
      {state.error && <p className="text-sm text-red-600">{state.error}</p>}

      {totals && (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
          {[
            ["Employees", totals.employees],
            ["Completed", totals.completed],
            ["Average final rating", orNoData(totals.averageFinalRating)],
            ["Tasks on time", orNoData(totals.onTimeRate, "%")],
            ["Punctuality", orNoData(totals.punctualityRate, "%")],
            ["DAR rate", orNoData(totals.darSubmissionRate, "%")],
          ].map(([label, value]) => (
            <div key={label} className="rounded-lg border border-slate-200 bg-white p-3">
              <p className="text-xs text-slate-500">{label}</p>
              <p className={`mt-1 text-lg font-bold ${value === "No data" ? "text-slate-400" : "text-slate-800"}`}>{value}</p>
            </div>
          ))}
        </div>
      )}

      {data?.departments?.length > 1 && (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs text-slate-500">
              <tr>
                {["Department", "Employees", "Completed", "Avg final", "On time", "Punctuality", "DAR rate"].map((h) => (
                  <th key={h} className="px-3 py-2 font-semibold">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.departments.map((d) => (
                <tr key={d.department} className="border-t border-slate-100">
                  <td className="px-3 py-2 font-semibold text-slate-700">{d.department}</td>
                  <td className="px-3 py-2">{d.employees}</td>
                  <td className="px-3 py-2">{d.completed}</td>
                  <td className="px-3 py-2">{orNoData(d.averageFinalRating)}</td>
                  <td className="px-3 py-2">{orNoData(d.onTimeRate, "%")}</td>
                  <td className="px-3 py-2">{orNoData(d.punctualityRate, "%")}</td>
                  <td className="px-3 py-2">{orNoData(d.darSubmissionRate, "%")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {data && (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs text-slate-500">
              <tr>
                {["Employee", "Department", "Status", "Average", "Overall", "Final", "On time", "Late days", "DAR rate", "Plan"].map((h) => (
                  <th key={h} className="px-3 py-2 font-semibold">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.rows.length === 0 && (
                <tr>
                  <td colSpan={10} className="px-3 py-6 text-center text-slate-500">
                    Nobody in this report.
                  </td>
                </tr>
              )}
              {data.rows.map((row) => (
                <tr key={row.employee._id} className="border-t border-slate-100">
                  <td className="px-3 py-2">
                    {row.review ? (
                      <button type="button" onClick={() => onOpenReview(row.review._id)} className="font-semibold text-indigo-600 hover:underline">
                        {row.employee.name}
                      </button>
                    ) : (
                      <span className="font-semibold text-slate-700">{row.employee.name}</span>
                    )}
                    <span className="block text-xs text-slate-400">{row.employee.employeeId}</span>
                  </td>
                  <td className="px-3 py-2">{row.employee.department}</td>
                  <td className="px-3 py-2">
                    <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${STATUS_TONE[row.status] || ""}`}>{row.status}</span>
                  </td>
                  <td className="px-3 py-2">{orNoData(row.averageRating)}</td>
                  <td className="px-3 py-2">{orNoData(row.overallRating)}</td>
                  <td className="px-3 py-2 font-semibold">{orNoData(row.finalRating)}</td>
                  <td className="px-3 py-2">{orNoData(row.facts?.tasks?.onTimeRate, "%")}</td>
                  <td className="px-3 py-2">{row.facts?.attendance?.noData ? "No data" : orNoData(row.facts?.attendance?.late)}</td>
                  <td className="px-3 py-2">{orNoData(row.facts?.dar?.submissionRate, "%")}</td>
                  <td className="px-3 py-2">{row.improvementPlan || ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
