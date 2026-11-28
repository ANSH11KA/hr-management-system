export function Sparkline({ data, color }) {
  const pts = Array.isArray(data) ? data.map(Number).filter(Number.isFinite) : [];
  if (pts.length < 2) return <div className="mt-2 h-7 border-b border-dashed border-slate-200" title="No trend data yet" />;
  const max = Math.max(...pts), min = Math.min(...pts), span = max - min || 1;
  const line = pts.map((p, i) => `${(i / (pts.length - 1)) * 100},${26 - ((p - min) / span) * 22}`).join(" ");
  return (
    <svg viewBox="0 0 100 28" preserveAspectRatio="none" className="mt-2 h-7 w-full" aria-label="7-day trend">
      <polygon points={`0,28 ${line} 100,28`} fill={color} opacity="0.12" />
      <polyline points={line} fill="none" stroke={color} strokeWidth="1.8" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}