// What the records say for the review period, beside the ratings. Never
// fills them in. Missing numbers show "No data".
import { orNoData } from "./perfAccess";

function Fact({ label, value, hint }) {
  return (
    <div className="rounded-lg bg-slate-50 p-3">
      <p className="text-xs text-slate-500">{label}</p>
      <p className={`mt-1 text-lg font-bold ${value === "No data" ? "text-slate-400" : "text-slate-800"}`}>{value}</p>
      {hint && <p className="text-xs text-slate-400">{hint}</p>}
    </div>
  );
}

export default function FactsPanel({ facts }) {
  if (!facts) return null;
  const { tasks = {}, attendance = {}, dar = {} } = facts;
  const count = (group, value) => (group.noData ? "No data" : orNoData(value));
  return (
    <section className="rounded-xl border border-slate-200 p-4">
      <h3 className="text-sm font-bold text-slate-800">From the records</h3>
      <p className="mb-3 text-xs text-slate-500">
        {facts.from} to {facts.to}. For reference only: the ratings are yours to give.
      </p>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        <Fact label="Tasks due" value={count(tasks, tasks.due)} hint={tasks.noData ? null : `${tasks.completed} completed, ${tasks.overdue} overdue`} />
        <Fact label="On time" value={orNoData(tasks.onTimeRate, "%")} hint={tasks.noData ? null : `${tasks.completedOnTime} on time, ${tasks.completedLate} late`} />
        <Fact label="Late days" value={count(attendance, attendance.late)} hint={attendance.noData ? null : `of ${attendance.present} present`} />
        <Fact label="Punctuality" value={orNoData(attendance.punctualityRate, "%")} hint={attendance.noData ? null : `${attendance.earlyDepartures} early departures`} />
        <Fact label="DARs submitted" value={dar.noData ? "No data" : `${dar.submitted}/${dar.due}`} hint={dar.noData ? null : `${dar.late} late, ${dar.missing} missing`} />
        <Fact label="DAR rate" value={orNoData(dar.submissionRate, "%")} hint={dar.averageHours != null ? `${dar.averageHours} h a day` : null} />
      </div>
    </section>
  );
}
