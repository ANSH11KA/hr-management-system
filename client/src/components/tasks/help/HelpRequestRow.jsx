import { useState } from "react";
import { ArrowRight, Check, ChevronDown } from "lucide-react";

import { getEmployeeName, formatDateTime } from "../taskUtils";
import { HELP_STATUS_STYLES, HISTORY_LABELS, getStagesDone, helpStages } from "./helpUtils";

function Stepper({ request }) {
  const done = getStagesDone(request);
  if (done === null) return null;
  const stages = helpStages(request);

  return (
    <ol className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px]">
      {stages.map((label, i) => {
        const isDone = i < done;
        const isCurrent = i === done;

        return (
          <li key={label} className="flex items-center gap-1.5">
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-semibold ${
                isDone ? "bg-emerald-100 text-emerald-700" : isCurrent ? "bg-amber-100 text-amber-700" : "bg-slate-100 text-slate-400"
              }`}
            >
              {isDone && <Check size={10} />}
              {label}
            </span>
            {i < stages.length - 1 && <ArrowRight size={11} className="text-slate-300" />}
          </li>
        );
      })}
    </ol>
  );
}

function ResponseLine({ label, response, positiveWord, by }) {
  if (!response?.decision) return null;
  const positive = response.decision === positiveWord;

  return (
    <p className="text-xs text-slate-600">
      <span className="font-semibold">{label}:</span>{" "}
      <span className={positive ? "text-emerald-700" : "text-rose-700"}>{response.decision}</span>
      {by && <span> by {by}</span>}
      {response.note && <span> — {response.note}</span>}
      {response.respondedAt && <span className="text-slate-400"> · {formatDateTime(response.respondedAt)}</span>}
    </p>
  );
}

// Two buttons; clicking one asks for an optional note (required when negative).
function ResponseActions({ positiveLabel, negativeLabel, submitting, onSubmit }) {
  const [choice, setChoice] = useState(null); // "positive" | "negative"
  const [note, setNote] = useState("");
  const [error, setError] = useState("");

  const submit = async () => {
    const positive = choice === "positive";
    if (!positive && !note.trim()) {
      setError("Please give a reason.");
      return;
    }
    setError("");
    const message = await onSubmit(positive, note.trim());
    if (message) {
      setError(message);
    } else {
      setChoice(null);
      setNote("");
    }
  };

  if (!choice) {
    return (
      <div className="mt-2 flex gap-2">
        <button onClick={() => setChoice("positive")} className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700">
          {positiveLabel}
        </button>
        {negativeLabel && (
          <button onClick={() => setChoice("negative")} className="rounded-lg border border-rose-200 px-3 py-1.5 text-xs font-semibold text-rose-600 hover:bg-rose-50">
            {negativeLabel}
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="mt-2 space-y-2">
      <textarea
        rows={2}
        maxLength={500}
        value={note}
        onChange={(e) => setNote(e.target.value)}
        placeholder={choice === "positive" ? "Add a note (optional)" : "Reason (required)"}
        className="w-full resize-none rounded-lg border border-slate-200 px-3 py-2 text-xs outline-none focus:border-blue-500"
      />
      {error && <p className="text-xs text-rose-600">{error}</p>}
      <div className="flex gap-2">
        <button
          onClick={submit}
          disabled={submitting}
          className={`rounded-lg px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-60 ${
            choice === "positive" ? "bg-emerald-600 hover:bg-emerald-700" : "bg-rose-600 hover:bg-rose-700"
          }`}
        >
          Confirm {choice === "positive" ? positiveLabel : negativeLabel}
        </button>
        <button
          onClick={() => {
            setChoice(null);
            setError("");
          }}
          className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50"
        >
          Back
        </button>
      </div>
    </div>
  );
}

// The helper's progress update: percent, hours spent, note. 100 completes.
function ProgressForm({ request, submitting, onSubmit }) {
  const [progress, setProgress] = useState(request.progress || 0);
  const [hours, setHours] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");

  const submit = async (e) => {
    e.preventDefault();
    const hoursValue = hours === "" ? 0 : Number(hours);
    if (!Number.isFinite(hoursValue) || hoursValue < 0 || hoursValue > 24) {
      setError("Hours must be from 0 to 24.");
      return;
    }
    if (progress === 100 && !window.confirm("Mark your help as completed?")) return;
    setError("");
    const message = await onSubmit({ progress, hours: hoursValue, note: note.trim() });
    if (message) setError(message);
    else {
      setHours("");
      setNote("");
    }
  };

  return (
    <form onSubmit={submit} className="mt-2 space-y-2">
      <div className="flex items-center gap-3">
        <input
          type="range"
          min={0}
          max={100}
          step={5}
          value={progress}
          onChange={(e) => setProgress(Number(e.target.value))}
          className="flex-1"
          aria-label="Progress"
        />
        <span className="w-10 text-right text-xs font-bold text-slate-700">{progress}%</span>
        <input
          type="number"
          min={0}
          max={24}
          step={0.25}
          value={hours}
          onChange={(e) => setHours(e.target.value)}
          placeholder="Hours"
          className="w-20 rounded-lg border border-slate-200 px-2 py-1 text-xs outline-none focus:border-blue-500"
        />
      </div>
      <textarea
        rows={2}
        maxLength={1000}
        value={note}
        onChange={(e) => setNote(e.target.value)}
        placeholder="What did you do? (optional)"
        className="w-full resize-none rounded-lg border border-slate-200 px-3 py-2 text-xs outline-none focus:border-blue-500"
      />
      {error && <p className="text-xs text-rose-600">{error}</p>}
      <button type="submit" disabled={submitting} className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-60">
        {progress === 100 ? "Mark completed" : "Save progress"}
      </button>
    </form>
  );
}

export default function HelpRequestRow({ request, submitting, highlighted, onHelperRespond, onManagerRespond, onProgress, onCancel, onRevoke }) {
  const [showHistory, setShowHistory] = useState(false);
  const requester = getEmployeeName(request.requestedBy);
  const helper = getEmployeeName(request.helper);
  const reviewer = request.manager?.name;
  const working = ["Approved", "In Progress", "Completed"].includes(request.status);
  const hours = (request.contributions || []).reduce((sum, c) => sum + (c.hours || 0), 0);
  const fallback = (request.history || []).some((h) => h.viaFallback);

  const handleCancel = async () => {
    if (!window.confirm("Cancel this help request?")) return;
    await onCancel(request._id);
  };

  return (
    <li id={`help-${request._id}`} className={`rounded-lg border bg-white p-3 ${highlighted ? "border-blue-400 ring-2 ring-blue-100" : "border-slate-200"}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate text-sm font-bold text-slate-800">{request.task?.title || "Task"}</p>
          <p className="text-xs text-slate-500">
            <span className="font-semibold text-slate-700">{requester}</span> asked <span className="font-semibold text-slate-700">{helper}</span> for help ·{" "}
            {formatDateTime(request.createdAt)}
          </p>
          <p className="text-[11px] text-slate-400">
            {request.reviewRequired === false ? "No review needed (same team)" : reviewer ? `Reviewer: ${reviewer}` : "Reviewed by HR"}
            {fallback && " · HR acted in place of the reviewer"}
          </p>
        </div>

        <span className={`shrink-0 rounded-md px-2 py-0.5 text-[11px] font-semibold ${HELP_STATUS_STYLES[request.status] || HELP_STATUS_STYLES.Cancelled}`}>
          {request.status}
          {request.status === "In Progress" ? ` · ${request.progress || 0}%` : ""}
        </span>
      </div>

      <p className="mt-2 whitespace-pre-wrap rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-700">
        <span className="font-semibold text-slate-500">Reason: </span>
        {request.reason}
      </p>

      <Stepper request={request} />

      {working && (
        <div className="mt-2">
          <div className="h-1.5 overflow-hidden rounded-full bg-slate-100">
            <div className="h-full rounded-full bg-indigo-500" style={{ width: `${request.progress || 0}%` }} />
          </div>
          <p className="mt-1 text-[11px] text-slate-500">
            {request.progress || 0}% · {Math.round(hours * 100) / 100} h by {helper}
          </p>
        </div>
      )}

      <div className="mt-2 space-y-1">
        <ResponseLine label="Helper" response={request.helperResponse} positiveWord="accepted" />
        <ResponseLine label="Review" response={request.managerResponse} positiveWord="approved" by={request.managerResponse?.respondedBy?.name} />
        {request.revocation?.revokedAt && (
          <p className="text-xs text-slate-600">
            <span className="font-semibold">Revoked</span>
            {request.revocation.revokedBy?.name && <span> by {request.revocation.revokedBy.name}</span>}
            {request.revocation.note && <span> — {request.revocation.note}</span>}
          </p>
        )}
      </div>

      {request.canHelperRespond && (
        <div className="mt-2 border-t border-slate-100 pt-2">
          <p className="text-xs font-semibold text-amber-700">{requester} needs your help on this task.</p>
          <ResponseActions
            positiveLabel="Accept"
            negativeLabel="Decline"
            submitting={submitting}
            onSubmit={(positive, note) => onHelperRespond(request._id, positive ? "accepted" : "declined", note)}
          />
        </div>
      )}

      {request.canManagerRespond && (
        <div className="mt-2 border-t border-slate-100 pt-2">
          <p className="text-xs font-semibold text-blue-700">{helper} accepted. Your approval is needed.</p>
          <ResponseActions
            positiveLabel="Approve"
            negativeLabel="Reject"
            submitting={submitting}
            onSubmit={(positive, note) => onManagerRespond(request._id, positive ? "approved" : "rejected", note)}
          />
        </div>
      )}

      {request.canProgress && (
        <div className="mt-2 border-t border-slate-100 pt-2">
          <p className="text-xs font-semibold text-indigo-700">Report your progress</p>
          <ProgressForm request={request} submitting={submitting} onSubmit={(payload) => onProgress(request._id, payload)} />
        </div>
      )}

      <div className="mt-2 flex flex-wrap items-center gap-3">
        {request.canCancel && (
          <button onClick={handleCancel} disabled={submitting} className="text-xs font-semibold text-slate-500 hover:text-rose-600 disabled:opacity-60">
            Cancel request
          </button>
        )}
        {request.canRevoke && (
          <button
            onClick={async () => {
              const note = window.prompt("Why is this help being revoked? (optional)");
              if (note === null) return;
              const message = await onRevoke(request._id, note.trim());
              if (message) window.alert(message);
            }}
            disabled={submitting}
            className="text-xs font-semibold text-slate-500 hover:text-rose-600 disabled:opacity-60"
          >
            Revoke help
          </button>
        )}
        {(request.history?.length > 0 || request.contributions?.length > 0) && (
          <button onClick={() => setShowHistory(!showHistory)} aria-expanded={showHistory} className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:text-blue-700">
            History
            <ChevronDown size={12} className={showHistory ? "rotate-180" : ""} />
          </button>
        )}
      </div>

      {showHistory && (
        <div className="mt-2 grid gap-3 border-t border-slate-100 pt-2 sm:grid-cols-2">
          <div>
            <p className="mb-1 text-[11px] font-bold uppercase tracking-wide text-slate-400">Status history</p>
            <ul className="space-y-1">
              {(request.history || []).map((h) => (
                <li key={h._id} className="text-xs text-slate-600">
                  <span className="font-semibold">{HISTORY_LABELS[h.action] || h.action}</span>
                  {h.by?.name && <span> · {h.by.name}</span>}
                  {h.viaFallback && <span className="text-amber-700"> (HR in place of the reviewer)</span>}
                  {h.fromStatus && h.toStatus && h.fromStatus !== h.toStatus && (
                    <span className="text-slate-400">
                      {" "}
                      · {h.fromStatus} → {h.toStatus}
                    </span>
                  )}
                  {h.note && <span> — {h.note}</span>}
                  <span className="text-slate-400"> · {formatDateTime(h.at)}</span>
                </li>
              ))}
              {!request.history?.length && <li className="text-xs text-slate-400">No history kept for this older request.</li>}
            </ul>
          </div>
          <div>
            <p className="mb-1 text-[11px] font-bold uppercase tracking-wide text-slate-400">Helper contributions</p>
            <ul className="space-y-1">
              {(request.contributions || []).map((c) => (
                <li key={c._id} className="text-xs text-slate-600">
                  <span className="font-semibold">{c.progress}%</span>
                  {c.hours > 0 && <span> · {c.hours} h</span>}
                  {c.note && <span> — {c.note}</span>}
                  <span className="text-slate-400"> · {formatDateTime(c.at)}</span>
                </li>
              ))}
              {!request.contributions?.length && <li className="text-xs text-slate-400">No updates yet.</li>}
            </ul>
          </div>
        </div>
      )}
    </li>
  );
}
