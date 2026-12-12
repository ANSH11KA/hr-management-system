import { percent } from "./homeUtils";

// Attendance for the selected day: on time, late, on leave, not checked
// in (fixed order and colours). Plain SVG; the legend repeats every number
// as text. A day without attendance shows an empty ring with the reason.
const R = 54;
const STROKE = 20;
const SIZE = 2 * (R + STROKE / 2);
const C = 2 * Math.PI * R;
const GAP = 2;

const SEGMENTS = [
  ["onTime", "On time", "var(--color-chart-ontime)"],
  ["late", "Late", "var(--color-chart-late)"],
  ["onLeave", "On leave", "var(--color-chart-leave)"],
  ["notCheckedIn", "Not checked in", "var(--color-chart-none)"],
];

export default function AttendanceDonut({ counts, reason }) {
  const values = SEGMENTS.map(([key, label, color]) => ({ key, label, color, value: counts?.[key] ?? 0 }));
  const total = reason ? 0 : values.reduce((sum, v) => sum + v.value, 0);
  const present = reason ? null : counts?.present ?? 0;

  let start = 0;
  const arcs = total
    ? values
        .filter((v) => v.value > 0)
        .map((v) => {
          const full = (v.value / total) * C;
          const len = Math.max(0, full - (values.filter((x) => x.value > 0).length > 1 ? GAP : 0));
          const arc = { ...v, len, offset: -start };
          start += full;
          return arc;
        })
    : [];

  const summary = reason
    ? `Attendance: ${reason}`
    : `Attendance: ${values.map((v) => `${v.label} ${v.value}`).join(", ")}; ${present} present of ${total}.`;

  return (
    <div className="flex flex-wrap items-center gap-4">
      <div className="relative shrink-0" style={{ width: SIZE, height: SIZE }}>
        <svg width={SIZE} height={SIZE} viewBox={`0 0 ${SIZE} ${SIZE}`} role="img" aria-label={summary}>
          <g transform={`rotate(-90 ${SIZE / 2} ${SIZE / 2})`} fill="none" strokeWidth={STROKE}>
            <circle cx={SIZE / 2} cy={SIZE / 2} r={R} stroke="var(--color-chart-track)" />
            {arcs.map((arc) => (
              <circle
                key={arc.key}
                className="home-donut-seg"
                cx={SIZE / 2}
                cy={SIZE / 2}
                r={R}
                stroke={arc.color}
                strokeDasharray={`${arc.len} ${C - arc.len}`}
                strokeDashoffset={arc.offset}
                style={{ "--c": C, "--len": arc.len, "--rest": C - arc.len }}
              />
            ))}
          </g>
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center" aria-hidden="true">
          <span className="text-stat font-bold text-ink">{present ?? "—"}</span>
          <span className="text-label text-ink-muted">{reason ? "no data yet" : "present"}</span>
        </div>
      </div>

      {reason ? (
        <p className="min-w-0 flex-1 text-label text-ink-muted">{reason}</p>
      ) : (
        <ul className="min-w-0 flex-1 space-y-1.5">
          {values.map((v) => (
            <li key={v.key} className="flex items-center gap-2 text-ui">
              <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: v.color }} aria-hidden="true" />
              <span className="min-w-0 flex-1 truncate text-ink">{v.label}</span>
              <span className="font-semibold tabular-nums text-ink">{v.value}</span>
              <span className="w-10 text-right tabular-nums text-ink-muted">{percent(v.value, total)}%</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
