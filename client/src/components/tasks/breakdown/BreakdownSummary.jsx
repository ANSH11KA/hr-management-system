import { useMemo } from "react";

import { formatDuration, minutesBetween } from "./breakdownUtils";

export default function BreakdownSummary({ steps }) {
  const summary = useMemo(() => {
    const total = steps.length;
    const completed = steps.filter((s) => s.status === "Completed").length;
    const openBlockers = steps.filter(
      (s) => s.hasBlocker && s.blockerStatus === "Open"
    ).length;
    const totalMinutes = steps.reduce((sum, s) => {
      const m = minutesBetween(s.startTime, s.endTime);
      return sum + (m && m > 0 ? m : 0);
    }, 0);

    return {
      total,
      completed,
      openBlockers,
      totalMinutes,
      percent: total ? Math.round((completed / total) * 100) : 0,
    };
  }, [steps]);

  return (
    <div className="grid grid-cols-2 gap-3 border-b border-slate-100 bg-slate-50/70 px-5 py-4 sm:grid-cols-4">
      <div>
        <p className="text-xs text-slate-400">Steps</p>
        <p className="text-lg font-bold text-slate-800">
          {summary.completed}/{summary.total}
          <span className="ml-1 text-xs font-medium text-slate-400">done</span>
        </p>
      </div>

      <div>
        <p className="text-xs text-slate-400">Planned time</p>
        <p className="text-lg font-bold text-slate-800">
          {formatDuration(summary.totalMinutes) || "0m"}
        </p>
      </div>

      <div>
        <p className="text-xs text-slate-400">Open blockers</p>
        <p
          className={`text-lg font-bold ${
            summary.openBlockers ? "text-red-600" : "text-slate-800"
          }`}
        >
          {summary.openBlockers}
        </p>
      </div>

      <div>
        <p className="mb-1 text-xs text-slate-400">
          Breakdown progress · {summary.percent}%
        </p>
        <div className="h-2 overflow-hidden rounded-full bg-slate-200">
          <div
            className="h-full rounded-full bg-emerald-500 transition-all"
            style={{ width: `${summary.percent}%` }}
          />
        </div>
      </div>
    </div>
  );
}
