import { ShieldAlert } from "lucide-react";

import { inputClass, labelClass } from "./breakdownUtils";

export default function BlockerSection({ step, canEdit, onChange }) {
  return (
    <div
      className={`rounded-xl border p-3 ${
        step.hasBlocker
          ? "border-red-200 bg-red-50/50"
          : "border-slate-200 bg-slate-50/60"
      }`}
    >
      <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold text-slate-700">
        <input
          type="checkbox"
          disabled={!canEdit}
          checked={step.hasBlocker}
          onChange={(e) => onChange({ hasBlocker: e.target.checked })}
          className="h-4 w-4 accent-red-600"
        />
        <ShieldAlert size={16} className="text-red-500" />
        This step has a blocker
      </label>

      {step.hasBlocker && (
        <div className="mt-3 space-y-3">
          <div>
            <label className={labelClass}>What is blocking this step? *</label>
            <textarea
              rows={2}
              maxLength={1000}
              disabled={!canEdit}
              value={step.blockerDescription}
              onChange={(e) => onChange({ blockerDescription: e.target.value })}
              placeholder="e.g. Waiting for server access from IT"
              className={`${inputClass} resize-none`}
            />
          </div>

          <div>
            <label className={labelClass}>
              How will you resolve it, or what can be done?
            </label>
            <textarea
              rows={2}
              maxLength={1000}
              disabled={!canEdit}
              value={step.resolutionPlan}
              onChange={(e) => onChange({ resolutionPlan: e.target.value })}
              placeholder="e.g. Raise a ticket with IT and follow up tomorrow"
              className={`${inputClass} resize-none`}
            />
          </div>

          <div>
            <label className={labelClass}>Blocker status</label>
            <select
              disabled={!canEdit}
              value={step.blockerStatus}
              onChange={(e) => onChange({ blockerStatus: e.target.value })}
              className={inputClass}
            >
              <option value="Open">Open — still blocked</option>
              <option value="Resolved">Resolved</option>
            </select>
          </div>

          {step.blockerStatus === "Resolved" && (
            <div>
              <label className={labelClass}>How was it resolved? *</label>
              <textarea
                rows={2}
                maxLength={1000}
                disabled={!canEdit}
                value={step.resolutionNote}
                onChange={(e) => onChange({ resolutionNote: e.target.value })}
                placeholder="Describe what fixed it..."
                className={`${inputClass} resize-none`}
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
