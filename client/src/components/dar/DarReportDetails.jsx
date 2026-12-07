import { HISTORY_LABELS } from "./darAccess";

const FIELDS = [
  ["workDescription", "Work description"],
  ["workCompleted", "Completed work"],
  ["inProgress", "Pending work"],
  ["blockers", "Challenges"],
  ["nextDayPlan", "Next-day plan"],
];

const when = (value) => (value ? new Date(value).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }) : "");

const DECISION_TEXT = { approved: "Approved", rejected: "Rejected", revision: "Sent back for revision" };
const DECISION_TONE = {
  approved: "border-emerald-200 bg-emerald-50 text-emerald-900",
  rejected: "border-rose-200 bg-rose-50 text-rose-900",
  revision: "border-amber-200 bg-amber-50 text-amber-900",
};

// The report-level fields, the reviewer's decision and the status history
// (older reports may have none of these).
export default function DarReportDetails({ report }) {
  const fields = FIELDS.filter(([key]) => report[key]);
  const decision = report.review?.decision;
  const history = report.history || [];

  if (!fields.length && !decision && !history.length) return null;

  return (
    <div className="space-y-3">
      {fields.length > 0 && (
        <dl className="grid gap-3 sm:grid-cols-2">
          {fields.map(([key, label]) => (
            <div key={key} className="rounded-xl bg-slate-50 p-3">
              <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">{label}</dt>
              <dd className="mt-1 whitespace-pre-line text-sm text-slate-700">{report[key]}</dd>
            </div>
          ))}
        </dl>
      )}

      {decision && (
        <div className={`rounded-xl border p-3 text-sm ${DECISION_TONE[decision] || ""}`}>
          <p className="font-semibold">
            {DECISION_TEXT[decision]}
            {report.review.by?.name ? ` by ${report.review.by.name}` : ""}
            {report.review.at ? ` · ${when(report.review.at)}` : ""}
          </p>
          {report.review.remarks && <p className="mt-1 whitespace-pre-line">{report.review.remarks}</p>}
        </div>
      )}

      {history.length > 0 && (
        <details className="rounded-xl border border-slate-200 p-3">
          <summary className="cursor-pointer text-xs font-semibold text-slate-600">History ({history.length})</summary>
          <ol className="mt-2 space-y-1">
            {history.map((entry) => (
              <li key={entry._id || `${entry.action}-${entry.at}`} className="text-xs text-slate-600">
                <span className="font-semibold">{HISTORY_LABELS[entry.action] || entry.action}</span>
                {entry.by?.name && <span> · {entry.by.name}</span>}
                {entry.fromStatus && entry.toStatus && entry.fromStatus !== entry.toStatus && (
                  <span className="text-slate-400">
                    {" "}
                    · {entry.fromStatus} → {entry.toStatus}
                  </span>
                )}
                {entry.note && <span> — {entry.note}</span>}
                <span className="text-slate-400"> · {when(entry.at)}</span>
              </li>
            ))}
          </ol>
        </details>
      )}
    </div>
  );
}
