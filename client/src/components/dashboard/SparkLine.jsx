export function Sparkline({ data, color }) {
  const pts = Array.isArray(data) ? data.map(Number).filter(Number.isFinite) : [];
  if (pts.length < 2) {
    return <div className="mt-1.5 flex h-6 items-end border-b border-dashed border-slate-200 text-[10px] text-slate-300">no history yet</div>;
  }
  const max = Math.max(...pts), min = Math.min(...pts), span = max - min || 1;
  const line = pts.map((p, i) => `${(i / (pts.length - 1)) * 100},${22 - ((p - min) / span) * 18}`).join(" ");
  return (
    <svg viewBox="0 0 100 24" preserveAspectRatio="none" className="mt-1.5 h-6 w-full" aria-label="7-day trend">
      <polygon points={`0,24 ${line} 100,24`} fill={color} opacity="0.12" />
      <polyline points={line} fill="none" stroke={color} strokeWidth="1.8" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}