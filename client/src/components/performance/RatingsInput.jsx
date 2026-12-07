// Eight criteria rated 1-5 with an optional comment each. value: { key:
// { rating, comment } }. Read-only when onChange is missing.
export default function RatingsInput({ criteria, value, onChange, compare }) {
  const set = (key, patch) => onChange?.({ ...value, [key]: { ...(value[key] || {}), ...patch } });
  return (
    <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
      {criteria.map((criterion) => {
        const current = value[criterion.key] || {};
        const other = compare?.[criterion.key];
        return (
          <div key={criterion.key} className="grid gap-2 p-3 sm:grid-cols-[11rem_1fr] sm:items-center">
            <div>
              <p className="text-sm font-semibold text-slate-700">{criterion.label}</p>
              {other?.rating && <p className="text-xs text-slate-400">Self: {other.rating}/5</p>}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  type="button"
                  disabled={!onChange}
                  onClick={() => set(criterion.key, { rating: current.rating === n ? null : n })}
                  aria-pressed={current.rating === n}
                  aria-label={`${criterion.label}: ${n} of 5`}
                  className={`h-8 w-8 rounded-lg text-sm font-bold ${
                    current.rating === n ? "bg-indigo-600 text-white" : "border border-slate-200 bg-white text-slate-600 hover:border-indigo-400"
                  } disabled:cursor-default disabled:hover:border-slate-200`}
                >
                  {n}
                </button>
              ))}
              {onChange ? (
                <input
                  value={current.comment || ""}
                  onChange={(e) => set(criterion.key, { comment: e.target.value })}
                  maxLength={500}
                  placeholder="Comment (optional)"
                  className="min-w-0 flex-1 rounded-lg border border-slate-200 px-3 py-1.5 text-sm"
                />
              ) : (
                current.comment && <span className="text-sm text-slate-500">{current.comment}</span>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

