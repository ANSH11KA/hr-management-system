import { dayMonth, weekday } from "./homeUtils";

// Average working hours on the last 6 working days: 2px line, 4px points
// with a 2px white ring, a dashed line at 8 hours. Values and dates are
// HTML text under each point, not SVG text. Days without data leave a gap.
const W = 600;
const H = 120;
const PAD = 12;
const TARGET = 8;

export default function HoursLine({ days = [] }) {
  const max = Math.max(TARGET + 1, ...days.map((d) => d.hours || 0));
  // Each point sits over the centre of its date column below.
  const x = (i) => ((i + 0.5) * W) / Math.max(days.length, 1);
  const y = (h) => H - PAD - (h / max) * (H - 2 * PAD);

  // One path segment per run of days that have data.
  let path = "";
  let length = 0;
  let last = null;
  days.forEach((d, i) => {
    if (d.hours === null || d.hours === undefined) {
      last = null;
      return;
    }
    const point = [x(i), y(d.hours)];
    path += `${last ? "L" : "M"}${point[0].toFixed(1)} ${point[1].toFixed(1)} `;
    if (last) length += Math.hypot(point[0] - last[0], point[1] - last[1]);
    last = point;
  });

  const summary = `Average working hours: ${days.map((d) => `${weekday(d.date)} ${dayMonth(d.date)} ${d.hours ?? "no data"}`).join(", ")}. Dashed line: ${TARGET} hours.`;

  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="block h-[120px] w-full" role="img" aria-label={summary}>
        <line x1={0} x2={W} y1={y(TARGET)} y2={y(TARGET)} stroke="var(--color-chart-none)" strokeWidth="1" strokeDasharray="4 4" vectorEffect="non-scaling-stroke" />
        {path && (
          <path
            key={path}
            className="home-line"
            d={path}
            fill="none"
            stroke="var(--color-chart-ontime)"
            strokeWidth="2"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
            style={{ "--path": Math.ceil(length * 2) || 1 }}
          />
        )}
      </svg>
      {/* Points as HTML so they stay round when the chart stretches. */}
      <div className="relative -mt-[120px] h-[120px]" aria-hidden="true">
        {days.map((d, i) =>
          d.hours === null || d.hours === undefined ? null : (
            <span
              key={d.date}
              className="absolute h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-chart-ontime box-content"
              style={{ left: `${(x(i) / W) * 100}%`, top: y(d.hours) }}
            />
          )
        )}
        <span className="absolute right-0 text-[11px] text-ink-muted" style={{ top: y(TARGET) - 16 }}>
          {TARGET} h
        </span>
      </div>
      <div className="mt-1 grid" style={{ gridTemplateColumns: `repeat(${Math.max(days.length, 1)}, minmax(0, 1fr))` }}>
        {days.map((d) => (
          <span key={d.date} className="text-center">
            <span className="block text-label font-semibold tabular-nums text-ink">{d.hours === null || d.hours === undefined ? "—" : `${d.hours} h`}</span>
            <span className="block text-[11px] text-ink-muted">
              {weekday(d.date)} {dayMonth(d.date)}
            </span>
          </span>
        ))}
      </div>
    </div>
  );
}
