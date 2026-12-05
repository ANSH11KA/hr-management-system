export default function CompletenessBar({ value = 0, label = "Profile completeness", compact = false }) {
  const pct = Math.max(0, Math.min(100, Math.round(value)));
  const fill = pct === 100 ? "bg-emerald-500" : "bg-indigo-600";

  return (
    <div className={compact ? "flex items-center gap-2" : "space-y-1.5"}>
      {!compact && (
        <div className="flex items-baseline justify-between gap-3 text-xs">
          <span className="font-medium text-slate-600">{label}</span>
          <span className="font-mono font-semibold text-slate-800">{pct}%</span>
        </div>
      )}
      <div
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
        className={`h-1.5 overflow-hidden rounded-full bg-slate-200 ${compact ? "w-24" : "w-full"}`}
      >
        <div className={`h-full rounded-full ${fill}`} style={{ width: `${pct}%` }} />
      </div>
      {compact && <span className="font-mono text-xs text-slate-700">{pct}%</span>}
    </div>
  );
}
