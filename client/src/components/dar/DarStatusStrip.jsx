import { useEffect, useState } from "react";
import { CalendarCheck } from "lucide-react";

import api from "../../api";
import { DAY_STATUS, orNoData } from "./darAccess";

const dayLabel = (date) => new Date(`${date}T00:00:00`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric" });

// The last 7 days: whether a DAR was expected and what happened.
// reloadKey: change it to load again (after a submission).
export default function DarStatusStrip({ reloadKey }) {
  const [data, setData] = useState(null);

  useEffect(() => {
    let ignore = false;
    api
      .get("/reports/me/status")
      .then((response) => {
        if (!ignore) setData(response.data);
      })
      .catch(() => {
        if (!ignore) setData(null);
      });
    return () => {
      ignore = true;
    };
  }, [reloadKey]);

  if (!data) return null;
  const { days = [], summary = {} } = data;
  const rate = summary.expected ? Math.round((summary.submitted / summary.expected) * 100) : null;

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm" aria-labelledby="dar-status-heading">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="dar-status-heading" className="flex items-center gap-2 text-sm font-bold text-slate-800">
          <CalendarCheck size={16} className="text-indigo-600" /> My DAR status, last 7 days
        </h2>
        <p className="text-xs text-slate-500">
          Submitted {summary.submitted ?? 0} of {summary.expected ?? 0} due · on time rate {orNoData(rate, "%")} · late {summary.late ?? 0} · {summary.hours ?? 0} h
        </p>
      </div>
      <ol className="mt-3 grid grid-cols-7 gap-1.5">
        {days.map((day) => {
          const meta = DAY_STATUS[day.status] || DAY_STATUS.not_expected;
          return (
            <li key={day.date} className={`rounded-lg px-1.5 py-2 text-center text-[11px] font-semibold ${meta.tone}`} title={day.leave ? `${meta.label} (${day.leave === "half" ? "half-day leave" : "leave"})` : meta.label}>
              <span className="block">{dayLabel(day.date)}</span>
              <span className="block">{day.leave === "full" ? "Leave" : meta.label}</span>
              {day.report?.isLate && <span className="block text-[10px]">late</span>}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
