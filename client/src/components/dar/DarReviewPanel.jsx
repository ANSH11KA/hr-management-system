import { useState } from "react";
import { CheckCircle2, RotateCcw, XCircle } from "lucide-react";

import api, { errMsg } from "../../api";

const DECISIONS = [
  { key: "approved", label: "Approve", icon: CheckCircle2, tone: "bg-emerald-600 hover:bg-emerald-700" },
  { key: "revision", label: "Request revision", icon: RotateCcw, tone: "bg-amber-600 hover:bg-amber-700" },
  { key: "rejected", label: "Reject", icon: XCircle, tone: "bg-rose-600 hover:bg-rose-700" },
];

const lineTitle = (line) => line.taskNameSnapshot || line.taskAssignment?.title || line.task?.title || "Work entry";

// One decision on the whole report, with optional remarks per line.
// Remarks are required unless approving (the server says so too).
export default function DarReviewPanel({ report, onDone }) {
  const [decision, setDecision] = useState("");
  const [remarks, setRemarks] = useState("");
  const [lineRemarks, setLineRemarks] = useState({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (!decision) return setError("Choose a decision.");
    if (decision !== "approved" && !remarks.trim()) return setError("Add remarks: what should change, or why it is rejected.");
    setBusy(true);
    setError("");
    try {
      const { data } = await api.post(`/reports/${report._id}/review`, {
        decision,
        remarks: remarks.trim(),
        lineRemarks: Object.entries(lineRemarks)
          .filter(([, value]) => value.trim())
          .map(([taskEntryId, value]) => ({ taskEntryId, remarks: value.trim() })),
      });
      onDone?.(data.message);
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="space-y-3 rounded-xl border border-indigo-200 bg-indigo-50/50 p-4" aria-label="Review this report">
      <p className="text-sm font-bold text-indigo-900">Your review</p>
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Decision">
        {DECISIONS.map(({ key, label, icon: Icon, tone }) => (
          <button
            key={key}
            type="button"
            role="radio"
            aria-checked={decision === key}
            onClick={() => setDecision(key)}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold ${decision === key ? `${tone} text-white` : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"}`}
          >
            <Icon size={14} /> {label}
          </button>
        ))}
      </div>
      <div>
        <label htmlFor={`remarks-${report._id}`} className="mb-1 block text-xs font-semibold text-slate-600">
          Remarks {decision && decision !== "approved" ? "(required)" : "(optional)"}
        </label>
        <textarea
          id={`remarks-${report._id}`}
          rows={2}
          maxLength={2000}
          value={remarks}
          onChange={(e) => setRemarks(e.target.value)}
          className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-400"
        />
      </div>
      {(report.tasks || []).length > 0 && (
        <details className="rounded-lg bg-white p-3">
          <summary className="cursor-pointer text-xs font-semibold text-slate-600">Remarks on single entries (optional)</summary>
          <div className="mt-2 space-y-2">
            {report.tasks.map((line) => (
              <div key={line._id}>
                <label htmlFor={`line-${line._id}`} className="mb-1 block text-xs text-slate-500">
                  {lineTitle(line)}
                </label>
                <input
                  id={`line-${line._id}`}
                  maxLength={1000}
                  value={lineRemarks[line._id] || ""}
                  onChange={(e) => setLineRemarks((current) => ({ ...current, [line._id]: e.target.value }))}
                  className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-sm outline-none focus:border-indigo-400"
                />
              </div>
            ))}
          </div>
        </details>
      )}
      {error && <p className="text-xs text-rose-600">{error}</p>}
      <button type="button" onClick={submit} disabled={busy} className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-60">
        {busy ? "Saving…" : "Save decision"}
      </button>
    </section>
  );
}
