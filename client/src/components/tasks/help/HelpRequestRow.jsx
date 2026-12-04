import { useState } from "react";
import { ArrowRight, Check } from "lucide-react";

import { getEmployeeName, formatDateTime } from "../taskUtils";
import { HELP_STATUS_STYLES, getStagesDone } from "./helpUtils";

const STAGES = ["Requested", "Teammate", "Manager"];

function Stepper({ status }) {
  const done = getStagesDone(status);
  if (done === null) return null;

  return (
    <ol className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px]">
      {STAGES.map((label, i) => {
        const isDone = i < done;
        const isCurrent = i === done;

        return (
          <li key={label} className="flex items-center gap-1.5">
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-semibold ${
                isDone
                  ? "bg-emerald-100 text-emerald-700"
                  : isCurrent
                  ? "bg-amber-100 text-amber-700"
                  : "bg-slate-100 text-slate-400"
              }`}
            >
              {isDone && <Check size={10} />}
              {label}
            </span>
            {i < STAGES.length - 1 && (
              <ArrowRight size={11} className="text-slate-300" />
            )}
          </li>
        );
      })}
    </ol>
  );
}

function ResponseLine({ label, response, positiveWord }) {
  if (!response?.decision) return null;

  const positive = response.decision === positiveWord;

  return (
    <p className="text-xs text-slate-600">
      <span className="font-semibold">{label}:</span>{" "}
      <span className={positive ? "text-emerald-700" : "text-rose-700"}>
        {response.decision}
      </span>
      {response.note && <span> — {response.note}</span>}
      {response.respondedAt && (
        <span className="text-slate-400">
          {" "}
          · {formatDateTime(response.respondedAt)}
        </span>
      )}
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
        <button
          onClick={() => setChoice("positive")}
          className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
        >
          {positiveLabel}
        </button>
        <button
          onClick={() => setChoice("negative")}
          className="rounded-lg border border-rose-200 px-3 py-1.5 text-xs font-semibold text-rose-600 hover:bg-rose-50"
        >
          {negativeLabel}
        </button>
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
        placeholder={
          choice === "positive" ? "Add a note (optional)" : "Reason (required)"
        }
        className="w-full resize-none rounded-lg border border-slate-200 px-3 py-2 text-xs outline-none focus:border-blue-500"
      />

      {error && <p className="text-xs text-rose-600">{error}</p>}

      <div className="flex gap-2">
        <button
          onClick={submit}
          disabled={submitting}
          className={`rounded-lg px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-60 ${
            choice === "positive"
              ? "bg-emerald-600 hover:bg-emerald-700"
              : "bg-rose-600 hover:bg-rose-700"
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

export default function HelpRequestRow({
  request,
  submitting,
  onHelperRespond,
  onManagerRespond,
  onCancel,
}) {
  const requester = getEmployeeName(request.requestedBy);
  const helper = getEmployeeName(request.helper);

  const handleCancel = async () => {
    if (!window.confirm("Cancel this help request?")) return;
    await onCancel(request._id);
  };

  return (
    <li className="rounded-lg border border-slate-200 bg-white p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate text-sm font-bold text-slate-800">
            {request.task?.title || "Task"}
          </p>
          <p className="text-xs text-slate-500">
            <span className="font-semibold text-slate-700">{requester}</span>{" "}
            asked{" "}
            <span className="font-semibold text-slate-700">{helper}</span> for
            help · {formatDateTime(request.createdAt)}
          </p>
        </div>

        <span
          className={`shrink-0 rounded-md px-2 py-0.5 text-[11px] font-semibold ${
            HELP_STATUS_STYLES[request.status] || HELP_STATUS_STYLES.Cancelled
          }`}
        >
          {request.status}
        </span>
      </div>

      <p className="mt-2 whitespace-pre-wrap rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-700">
        <span className="font-semibold text-slate-500">Reason: </span>
        {request.reason}
      </p>

      <Stepper status={request.status} />

      <div className="mt-2 space-y-1">
        <ResponseLine
          label="Teammate"
          response={request.helperResponse}
          positiveWord="accepted"
        />
        <ResponseLine
          label="Manager"
          response={request.managerResponse}
          positiveWord="approved"
        />
      </div>

      {request.canHelperRespond && (
        <div className="mt-2 border-t border-slate-100 pt-2">
          <p className="text-xs font-semibold text-amber-700">
            {requester} needs your help on this task.
          </p>
          <ResponseActions
            positiveLabel="Accept"
            negativeLabel="Decline"
            submitting={submitting}
            onSubmit={(positive, note) =>
              onHelperRespond(request._id, positive ? "accept" : "decline", note)
            }
          />
        </div>
      )}

      {request.canManagerRespond && (
        <div className="mt-2 border-t border-slate-100 pt-2">
          <p className="text-xs font-semibold text-blue-700">
            {helper} accepted. Your approval is needed.
          </p>
          <ResponseActions
            positiveLabel="Approve"
            negativeLabel="Reject"
            submitting={submitting}
            onSubmit={(positive, note) =>
              onManagerRespond(request._id, positive ? "approve" : "reject", note)
            }
          />
        </div>
      )}

      {request.canCancel && (
        <button
          onClick={handleCancel}
          disabled={submitting}
          className="mt-2 text-xs font-semibold text-slate-500 hover:text-rose-600 disabled:opacity-60"
        >
          Cancel request
        </button>
      )}
    </li>
  );
}
