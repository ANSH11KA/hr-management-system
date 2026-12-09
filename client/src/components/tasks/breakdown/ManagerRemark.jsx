import { MessageSquare, Save, Loader2, CheckCircle2 } from "lucide-react";

import { formatDate, inputClass, personName } from "./breakdownUtils";

// Editable for managers/admins, read-only for the employee.
export default function ManagerRemark({
  step,
  canReview,
  saving,
  saved,
  onChange,
  onSave,
}) {
  if (!canReview) {
    if (!step.managerRemark) return null;

    return (
      <div className="rounded-xl border border-violet-200 bg-violet-50/60 p-3">
        <p className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-violet-700">
          <MessageSquare size={14} />
          Manager remark
          {personName(step.managerRemarkBy) && (
            <span className="font-normal text-violet-500">
              · by {personName(step.managerRemarkBy)}
            </span>
          )}
          {step.managerRemarkAt && (
            <span className="font-normal text-violet-500">
              · {formatDate(step.managerRemarkAt)}
            </span>
          )}
        </p>
        <p className="whitespace-pre-wrap text-sm text-slate-700">
          {step.managerRemark}
        </p>
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-violet-200 bg-violet-50/60 p-3">
      <label className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-violet-700">
        <MessageSquare size={14} />
        Your remark on this step
      </label>

      {step._id ? (
        <>
          <textarea
            rows={2}
            maxLength={1000}
            value={step.managerRemark}
            onChange={(e) => onChange(e.target.value)}
            placeholder="Give feedback, approve, or ask for changes..."
            className={`${inputClass} resize-none`}
          />

          <div className="mt-2 flex items-center justify-between gap-2">
            <span className="text-xs text-slate-500">
              {saved ? (
                <span className="inline-flex items-center gap-1 text-emerald-600">
                  <CheckCircle2 size={13} />
                  Remark saved
                </span>
              ) : step.managerRemarkAt ? (
                `Last updated ${formatDate(step.managerRemarkAt)}${personName(step.managerRemarkBy) ? ` by ${personName(step.managerRemarkBy)}` : ""}`
              ) : (
                ""
              )}
            </span>

            <button
              type="button"
              disabled={saving}
              onClick={onSave}
              className="inline-flex items-center gap-2 rounded-xl bg-violet-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-violet-700 disabled:opacity-60"
            >
              {saving ? (
                <Loader2 size={14} className="animate-spin" />
              ) : (
                <Save size={14} />
              )}
              Save remark
            </button>
          </div>
        </>
      ) : (
        <p className="text-xs text-slate-500">This step is not saved yet.</p>
      )}
    </div>
  );
}
