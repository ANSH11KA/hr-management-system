import {
  ChevronDown,
  CalendarDays,
  Clock,
  ShieldAlert,
  MessageSquare,
  FileText,
} from "lucide-react";

import {
  stepStatusStyles,
  formatDate,
  formatTime,
  formatDuration,
  minutesBetween,
} from "./breakdownUtils";

function Field({ label, children }) {
  return (
    <div>
      <p className="text-[11px] text-slate-400">{label}</p>
      <p className="text-sm font-semibold text-slate-700">{children}</p>
    </div>
  );
}

// One breakdown step. Click the row to show its full details,
// including the employee remark and the manager remark.
export default function BreakdownStepRow({ step, index, open, onToggle }) {
  const duration = formatDuration(minutesBetween(step.startTime, step.endTime));
  const blocker = step.blocker || {};
  const openBlocker = blocker.hasBlocker && blocker.status === "Open";

  return (
    <li
      className={`rounded-lg border bg-white ${
        openBlocker ? "border-red-200" : "border-slate-200"
      }`}
    >
      {/* ROW */}

      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="flex w-full items-center gap-2.5 px-3 py-2 text-left"
      >
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-blue-600 text-[11px] font-bold text-white">
          {index + 1}
        </span>

        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold text-slate-800">
            {step.title || "Untitled step"}
          </span>

          <span className="flex flex-wrap items-center gap-x-3 text-xs text-slate-500">
            <span className="inline-flex items-center gap-1">
              <CalendarDays size={12} />
              {formatDate(step.date)}
            </span>

            <span className="inline-flex items-center gap-1">
              <Clock size={12} />
              {formatTime(step.startTime)} – {formatTime(step.endTime)}
              {duration && <span className="text-slate-400">({duration})</span>}
            </span>
          </span>
        </span>

        <span className="flex shrink-0 items-center gap-1.5">
          {blocker.hasBlocker && (
            <span
              title={openBlocker ? "Blocked" : "Blocker resolved"}
              className={`rounded-md p-1 ${
                openBlocker
                  ? "bg-red-100 text-red-700"
                  : "bg-emerald-100 text-emerald-700"
              }`}
            >
              <ShieldAlert size={12} />
            </span>
          )}

          {step.managerRemark && (
            <span
              title="Manager remark added"
              className="rounded-md bg-violet-100 p-1 text-violet-700"
            >
              <MessageSquare size={12} />
            </span>
          )}

          <span
            className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${
              stepStatusStyles[step.status] || stepStatusStyles.Incomplete
            }`}
          >
            {step.status || "Incomplete"}
          </span>
        </span>

        <ChevronDown
          size={16}
          className={`shrink-0 text-slate-400 transition-transform ${
            open ? "rotate-180" : ""
          }`}
        />
      </button>

      {/* DETAILS */}

      {open && (
        <div className="space-y-3 border-t border-slate-100 p-3">
          {step.description && (
            <div>
              <p className="text-[11px] text-slate-400">What will be done</p>
              <p className="whitespace-pre-wrap text-sm text-slate-700">
                {step.description}
              </p>
            </div>
          )}

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Field label="Date">{formatDate(step.date)}</Field>
            <Field label="Start time">{formatTime(step.startTime)}</Field>
            <Field label="End time">{formatTime(step.endTime)}</Field>
            <Field label="Duration">{duration || "—"}</Field>
          </div>

          {blocker.hasBlocker && (
            <div
              className={`space-y-1.5 rounded-lg border p-2.5 ${
                openBlocker
                  ? "border-red-200 bg-red-50/60"
                  : "border-emerald-200 bg-emerald-50/60"
              }`}
            >
              <p
                className={`flex items-center gap-1.5 text-xs font-semibold ${
                  openBlocker ? "text-red-700" : "text-emerald-700"
                }`}
              >
                <ShieldAlert size={13} />
                Blocker · {openBlocker ? "Open" : "Resolved"}
              </p>

              <div>
                <p className="text-[11px] text-slate-400">What is blocking</p>
                <p className="whitespace-pre-wrap text-sm text-slate-700">
                  {blocker.description || "—"}
                </p>
              </div>

              <div>
                <p className="text-[11px] text-slate-400">
                  How it will be resolved
                </p>
                <p className="whitespace-pre-wrap text-sm text-slate-700">
                  {blocker.resolutionPlan || "—"}
                </p>
              </div>

              {blocker.status === "Resolved" && (
                <div>
                  <p className="text-[11px] text-slate-400">
                    How it was resolved
                  </p>
                  <p className="whitespace-pre-wrap text-sm text-slate-700">
                    {blocker.resolutionNote || "—"}
                  </p>
                </div>
              )}
            </div>
          )}

          {/* REMARKS */}

          <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
              <p className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-slate-500">
                <FileText size={13} />
                Employee remark
              </p>

              {step.employeeRemark ? (
                <p className="whitespace-pre-wrap text-sm text-slate-700">
                  {step.employeeRemark}
                </p>
              ) : (
                <p className="text-sm italic text-slate-400">No remark added.</p>
              )}
            </div>

            <div className="rounded-lg border border-violet-200 bg-violet-50/60 p-2.5">
              <p className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-violet-700">
                <MessageSquare size={13} />
                Manager remark
                {step.managerRemark && step.managerRemarkAt && (
                  <span className="font-normal text-violet-500">
                    · {formatDate(step.managerRemarkAt)}
                  </span>
                )}
              </p>

              {step.managerRemark ? (
                <p className="whitespace-pre-wrap text-sm text-slate-700">
                  {step.managerRemark}
                </p>
              ) : (
                <p className="text-sm italic text-slate-400">
                  No remark from the manager yet.
                </p>
              )}
            </div>
          </div>
        </div>
      )}
    </li>
  );
}
