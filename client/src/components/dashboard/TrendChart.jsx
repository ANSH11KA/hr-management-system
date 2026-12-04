const short = l => new Date(`${l}T00:00:00`).toLocaleDateString("en-IN", { day: "2-digit", month: "short" });

// Multi-line 7-day chart. Hover a dot to read its exact value.
export function TrendChart({ title, labels = [], series = [] }) {
  const valid = series.filter(s => Array.isArray(s.values) && s.values.length === labels.length);
  const has = labels.length > 1 && valid.length > 0;
  const W = 600, H = 170, L = 30, R = 10, T = 10, B = 24;
  const max = Math.max(1, ...valid.flatMap(s => s.values.map(Number).filter(Number.isFinite)));
  const x = i => L + (i / (labels.length - 1)) * (W - L - R);
  const y = v => H - B - (Number(v) / max) * (H - T - B);

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-bold text-slate-900">{title}</h3>
        <div className="flex gap-3 text-[11px] text-slate-500">
          {series.map(s => <span key={s.name} className="inline-flex items-center gap-1"><i className="h-2 w-2 rounded-full" style={{ background: s.color }} />{s.name}</span>)}
        </div>
      </div>
      {!has ? (
        <p className="py-10 text-center text-xs text-slate-400">The graph appears once a few days of data are recorded.</p>
      ) : (
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={title}>
          {[0, 0.5, 1].map(f => (
            <g key={f}>
              <line x1={L} x2={W - R} y1={y(max * f)} y2={y(max * f)} stroke="#e2e8f0" strokeDasharray="3 3" />
              <text x={L - 6} y={y(max * f) + 3} textAnchor="end" fontSize="10" fill="#94a3b8">{Math.round(max * f * 10) / 10}</text>
            </g>
          ))}
          {valid.map(s => (
            <g key={s.name}>
              <polyline fill="none" stroke={s.color} strokeWidth="2" points={s.values.map((v, i) => `${x(i)},${y(v)}`).join(" ")} />
              {s.values.map((v, i) => (
                <circle key={i} cx={x(i)} cy={y(v)} r="4" fill={s.color} className="cursor-pointer"><title>{`${s.name}: ${v} · ${short(labels[i])}`}</title></circle>
              ))}
            </g>
          ))}
          {labels.map((l, i) => <text key={l} x={x(i)} y={H - 6} textAnchor="middle" fontSize="10" fill="#94a3b8">{short(l)}</text>)}
        </svg>
      )}
    </section>
  );
}