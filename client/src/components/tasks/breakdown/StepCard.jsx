import {
  Trash2,
  ChevronDown,
  ChevronUp,
  ShieldAlert,
  MessageSquare,
  ArrowUp,
  ArrowDown,
  CalendarDays,
  Clock,
} from "lucide-react";

import BlockerSection from "./BlockerSection";
import ManagerRemark from "./ManagerRemark";
import { StepAuthor, StepHelp } from "./StepMeta";
import {
  STEP_STATUSES,
  stepStatusStyles,
  inputClass,
  labelClass,
  formatDate,
  formatTime,
  formatDuration,
  minutesBetween,
  helpRequestLabel,
} from "./breakdownUtils";

export default function StepCard({
  step,
  index,
  total,
  open,
  taskDueDate,
  canEdit,
  canReview,
  helpOptions = [],
  remarkSaving,
  remarkSaved,
  onToggle,
  onChange,
  onMove,
  onRemove,
  onRemarkChange,
  onSaveRemark,
}) {
  const duration = formatDuration(minutesBetween(step.startTime, step.endTime));
  const pastDue =
    taskDueDate && step.date && step.date > String(taskDueDate).slice(0, 10);
  const openBlocker = step.hasBlocker && step.blockerStatus === "Open";

  // The task's help requests to link, plus the linked one if it is no
  // longer in the list (e.g. the user can't see help requests).
  const linkedMissing =
    step.helpRequest && !helpOptions.some((request) => String(request._id) === step.helpRequest);

  return (
    <li
      className={`rounded-2xl border bg-white ${
        openBlocker ? "border-red-200" : "border-slate-200"
      }`}
    >
      {/* HEADER */}

      <div className="flex items-start gap-3 p-4">
        <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-blue-600 text-sm font-bold text-white">
          {index + 1}
        </div>

        <button type="button" onClick={onToggle} className="min-w-0 flex-1 text-left">
          <p className="break-words text-sm font-bold text-slate-800">
            {step.title || "Untitled step"}
          </p>

          <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
            <span className="inline-flex items-center gap-1">
              <CalendarDays size={13} />
              {formatDate(step.date)}
            </span>

            <span className="inline-flex items-center gap-1">
              <Clock size={13} />
              {formatTime(step.startTime)} – {formatTime(step.endTime)}
              {duration && <span className="text-slate-400">({duration})</span>}
            </span>
          </div>

          <div className="mt-1 space-y-0.5">
            <StepAuthor step={step} />
            <StepHelp step={step} />
          </div>

          <div className="mt-2 flex flex-wrap gap-2">
            <span
              className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${
                stepStatusStyles[step.status]
              }`}
            >
              {step.status}
            </span>

            {step.hasBlocker && (
              <span
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold ${
                  openBlocker
                    ? "bg-red-100 text-red-700"
                    : "bg-emerald-100 text-emerald-700"
                }`}
              >
                <ShieldAlert size={12} />
                {openBlocker ? "Blocked" : "Blocker resolved"}
              </span>
            )}

            {step.managerRemark && (
              <span className="inline-flex items-center gap-1 rounded-lg bg-violet-100 px-2.5 py-1 text-xs font-semibold text-violet-700">
                <MessageSquare size={12} />
                Manager remark
              </span>
            )}

            {pastDue && (
              <span className="rounded-lg bg-amber-100 px-2.5 py-1 text-xs font-semibold text-amber-700">
                After task due date
              </span>
            )}
          </div>
        </button>

        <div className="flex shrink-0 items-center gap-1">
          {canEdit && (
            <>
              <button
                type="button"
                title="Move up"
                disabled={index === 0}
                onClick={() => onMove(-1)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-30"
              >
                <ArrowUp size={16} />
              </button>
              <button
                type="button"
                title="Move down"
                disabled={index === total - 1}
                onClick={() => onMove(1)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-30"
              >
                <ArrowDown size={16} />
              </button>
              <button
                type="button"
                title="Remove step"
                onClick={onRemove}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
              >
                <Trash2 size={16} />
              </button>
            </>
          )}

          <button
            type="button"
            onClick={onToggle}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            {open ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
          </button>
        </div>
      </div>

      {/* DETAILS */}

      {open && (
        <div className="space-y-4 border-t border-slate-100 p-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className={labelClass}>Step title *</label>
              <input
                type="text"
                maxLength={150}
                disabled={!canEdit}
                value={step.title}
                onChange={(e) => onChange({ title: e.target.value })}
                placeholder="e.g. Collect requirements from the client"
                className={inputClass}
              />
            </div>

            <div className="sm:col-span-2">
              <label className={labelClass}>What will you do in this step?</label>
              <textarea
                rows={2}
                maxLength={1000}
                disabled={!canEdit}
                value={step.description}
                onChange={(e) => onChange({ description: e.target.value })}
                placeholder="Describe the work for this chunk..."
                className={`${inputClass} resize-none`}
              />
            </div>

            <div>
              <label className={labelClass}>Date *</label>
              <input
                type="date"
                disabled={!canEdit}
                value={step.date}
                onChange={(e) => onChange({ date: e.target.value })}
                className={inputClass}
              />
            </div>

            <div>
              <label className={labelClass}>Status *</label>
              <select
                disabled={!canEdit}
                value={step.status}
                onChange={(e) => onChange({ status: e.target.value })}
                className={inputClass}
              >
                {STEP_STATUSES.map((status) => (
                  <option key={status} value={status}>
                    {status}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className={labelClass}>Start time *</label>
              <input
                type="time"
                disabled={!canEdit}
                value={step.startTime}
                onChange={(e) => onChange({ startTime: e.target.value })}
                className={inputClass}
              />
            </div>

            <div>
              <label className={labelClass}>End time *</label>
              <input
                type="time"
                disabled={!canEdit}
                value={step.endTime}
                onChange={(e) => onChange({ endTime: e.target.value })}
                className={inputClass}
              />
            </div>
          </div>

          <div>
            <label className={labelClass}>Help taken on this step</label>
            <select
              disabled={!canEdit}
              value={step.helpRequest || ""}
              onChange={(e) => {
                const value = e.target.value;
                onChange({
                  helpRequest: value,
                  helpRequestInfo: helpOptions.find((request) => String(request._id) === value) || null,
                });
              }}
              className={inputClass}
            >
              <option value="">No help taken</option>
              {linkedMissing && (
                <option value={step.helpRequest}>
                  {step.helpRequestInfo ? helpRequestLabel(step.helpRequestInfo) : "Linked help request"}
                </option>
              )}
              {helpOptions.map((request) => (
                <option key={request._id} value={String(request._id)}>
                  {helpRequestLabel(request)}
                </option>
              ))}
            </select>
            {canEdit && helpOptions.length === 0 && !step.helpRequest && (
              <p className="mt-1 text-[11px] text-slate-400">
                This task has no help requests yet. Ask for help from the task card, then link it here.
              </p>
            )}
          </div>

          <BlockerSection step={step} canEdit={canEdit} onChange={onChange} />

          <div>
            <label className={labelClass}>Employee remark</label>
            <textarea
              rows={2}
              maxLength={1000}
              disabled={!canEdit}
              value={step.employeeRemark}
              onChange={(e) => onChange({ employeeRemark: e.target.value })}
              placeholder={
                canEdit ? "Add a note about how this step went..." : "No remark added."
              }
              className={`${inputClass} resize-none`}
            />
          </div>

          <ManagerRemark
            step={step}
            canReview={canReview}
            saving={remarkSaving}
            saved={remarkSaved}
            onChange={onRemarkChange}
            onSave={onSaveRemark}
          />
        </div>
      )}
    </li>
  );
}
