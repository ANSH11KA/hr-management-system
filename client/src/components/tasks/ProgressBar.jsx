export default function ProgressBar({ value = 0 }) {
  const safe = Math.min(100, Math.max(0, value));

  return (
    <div className="flex items-center gap-2" title={`Progress: ${safe}%`}>
      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100">
        <div
          className="h-full rounded-full bg-blue-600 transition-all"
          style={{ width: `${safe}%` }}
        />
      </div>
      <span className="w-9 text-right text-xs font-semibold text-slate-600">
        {safe}%
      </span>
    </div>
  );
}
