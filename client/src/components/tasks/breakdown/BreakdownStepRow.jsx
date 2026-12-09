import { useState } from "react";
import { ChevronDown, ShieldAlert, MessageSquare, FileText } from "lucide-react";

import {
  stepStatusStyles,
  formatDate,
  formatTime,
  formatDuration,
  minutesBetween,
  normalizeStep,
  personName,
} from "./breakdownUtils";
import { StepAuthor, StepHelp } from "./StepMeta";

// One breakdown step.
//  - date + time are shown once, in small text, under the title
//  - the arrow shows everything about the step: who added it, help taken,
//    the description, any blocker, and the employee and manager remarks
//  - the "Remarks" button shows just the two remarks
export default function BreakdownStepRow({ step, index, open, onToggle }) {
  const [remarksOpen, setRemarksOpen] = useState(false);

  const duration = formatDuration(minutesBetween(step.startTime, step.endTime));
  const blocker = step.blocker || {};
  const openBlocker = blocker.hasBlocker && blocker.status === "Open";
  const hasRemarks = Boolean(step.employeeRemark || step.managerRemark);
  const meta = normalizeStep(step, index);
  const author = personName(step.createdBy);
  const reviewer = personName(step.managerRemarkBy);

  return (
    <li
      className={`rounded-lg border bg-white ${
        openBlocker ? "border-red-200" : "border-slate-200"
      }`}
    >
      {/* ROW */}

      <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 px-3 py-2">
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={open}
          className="flex min-w-0 flex-1 basis-40 items-center gap-2.5 text-left"
        >
          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-blue-600 text-[11px] font-bold text-white">
            {index + 1}
          </span>

          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-semibold text-slate-800">
              {step.title || "Untitled step"}
            </span>

            <span className="block truncate text-[11px] leading-tight text-slate-400">
              {formatDate(step.date)} · {formatTime(step.startTime)} –{" "}
              {formatTime(step.endTime)}
              {duration && ` · ${duration}`}
              {author && ` · by ${author}`}
            </span>
          </span>
        </button>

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

          <span
            className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${
              stepStatusStyles[step.status] || stepStatusStyles.Incomplete
            }`}
          >
            {step.status || "Incomplete"}
          </span>

          <button
            type="button"
            onClick={() => setRemarksOpen((prev) => !prev)}
            aria-expanded={remarksOpen}
            className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-semibold ${
              remarksOpen
                ? "border-violet-300 bg-violet-50 text-violet-700"
                : "border-slate-200 text-slate-600 hover:bg-slate-50"
            }`}
          >
            <MessageSquare size={12} />
            Remarks
            {hasRemarks && (
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  step.managerRemark ? "bg-violet-500" : "bg-slate-400"
                }`}
              />
            )}
          </button>

          <button
            type="button"
            onClick={onToggle}
            aria-label="Toggle details"
            className="rounded-md p-1 text-slate-400 hover:bg-slate-100"
          >
            <ChevronDown
              size={16}
              className={`transition-transform ${open ? "rotate-180" : ""}`}
            />
          </button>
        </span>
      </div>

      {/* REMARKS (only after clicking the Remarks button) */}

      {remarksOpen && (
        <div className="grid grid-cols-1 gap-2 border-t border-slate-100 p-2.5 md:grid-cols-2">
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
              {step.managerRemark && reviewer && (
                <span className="font-normal text-violet-500">· {reviewer}</span>
              )}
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
      )}

      {/* DETAILS (arrow) */}

      {open && (
        <div className="space-y-3 border-t border-slate-100 p-3">
          <div className="space-y-0.5">
            <StepAuthor step={meta} />
            <StepHelp step={meta} />
          </div>

          {step.description && (
            <div>
              <p className="text-[11px] text-slate-400">What will be done</p>
              <p className="whitespace-pre-wrap text-sm text-slate-700">
                {step.description}
              </p>
            </div>
          )}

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

          <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
            <div>
              <p className="text-[11px] text-slate-400">Employee remark</p>
              <p className={`whitespace-pre-wrap text-sm ${step.employeeRemark ? "text-slate-700" : "italic text-slate-400"}`}>
                {step.employeeRemark || "No remark added."}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-slate-400">
                Manager remark
                {step.managerRemark && reviewer && ` · ${reviewer}`}
                {step.managerRemark && step.managerRemarkAt && ` · ${formatDate(step.managerRemarkAt)}`}
              </p>
              <p className={`whitespace-pre-wrap text-sm ${step.managerRemark ? "text-slate-700" : "italic text-slate-400"}`}>
                {step.managerRemark || "No remark from the manager yet."}
              </p>
            </div>
          </div>
        </div>
      )}
    </li>
  );
}
