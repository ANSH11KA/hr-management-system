import { CircleAlert, CheckCircle2, X } from "lucide-react";

export default function TaskAlerts({
  error,
  success,
  onClearError,
  onClearSuccess,
}) {
  return (
    <>
      {error && (
        <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-700">
          <CircleAlert size={18} className="mt-0.5 shrink-0" />
          <span className="flex-1">{error}</span>
          <button onClick={onClearError}>
            <X size={17} />
          </button>
        </div>
      )}

      {success && (
        <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-sm text-emerald-700">
          <CheckCircle2 size={18} />
          <span className="flex-1">{success}</span>
          <button onClick={onClearSuccess}>
            <X size={17} />
          </button>
        </div>
      )}
    </>
  );
}
