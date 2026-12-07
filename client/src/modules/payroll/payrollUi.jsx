// Small shared pieces for the payroll pages.
import { AlertCircle, CheckCircle2, RefreshCw, X } from "lucide-react";

// { kind: "error" | "success" | "warning" | "info", text, fields }
export function Notice({ notice, onClose }) {
  if (!notice?.text) return null;
  const tone = {
    error: "border-red-200 bg-red-50 text-red-700",
    success: "border-green-200 bg-green-50 text-green-700",
    warning: "border-amber-200 bg-amber-50 text-amber-800",
    info: "border-blue-200 bg-blue-50 text-blue-800",
  }[notice.kind || "info"];
  const Icon = notice.kind === "success" ? CheckCircle2 : AlertCircle;
  const fields = notice.fields && typeof notice.fields === "object" ? Object.entries(notice.fields) : [];
  return (
    <div role={notice.kind === "error" ? "alert" : "status"} className={`flex items-start gap-2 rounded-xl border p-3 text-sm ${tone}`}>
      <Icon size={18} className="mt-0.5 shrink-0" />
      <div className="min-w-0 flex-1">
        <p>{notice.text}</p>
        {fields.length > 0 && (
          <ul className="mt-1 list-disc pl-5 text-xs">
            {fields.map(([key, message]) => (
              <li key={key}>
                <span className="font-semibold">{key}:</span> {String(message)}
              </li>
            ))}
          </ul>
        )}
      </div>
      {onClose && (
        <button type="button" onClick={onClose} aria-label="Dismiss" className="shrink-0">
          <X size={16} />
        </button>
      )}
    </div>
  );
}

export function Loading({ text = "Loading..." }) {
  return (
    <div className="flex items-center justify-center gap-2 p-10 text-sm text-slate-500">
      <RefreshCw size={16} className="animate-spin" />
      {text}
    </div>
  );
}

export function Empty({ title, text }) {
  return (
    <div className="p-10 text-center">
      <p className="font-semibold text-slate-700">{title}</p>
      {text && <p className="mt-1 text-sm text-slate-500">{text}</p>}
    </div>
  );
}

export function Card({ title, subtitle, actions, children }) {
  return (
    <section className="rounded-2xl border border-slate-200 bg-white shadow-sm">
      {(title || actions) && (
        <div className="flex flex-col gap-3 border-b border-slate-100 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            {title && <h2 className="font-bold text-slate-800">{title}</h2>}
            {subtitle && <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>}
          </div>
          {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

export function Field({ label, hint, error, children }) {
  return (
    <label className="block text-sm">
      <span className="mb-1 block font-semibold text-slate-700">{label}</span>
      {children}
      {hint && !error && <span className="mt-1 block text-xs text-slate-500">{hint}</span>}
      {error && <span className="mt-1 block text-xs text-red-600">{error}</span>}
    </label>
  );
}

export function Badge({ tone = "bg-slate-100 text-slate-700", children }) {
  return <span className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ${tone}`}>{children}</span>;
}

