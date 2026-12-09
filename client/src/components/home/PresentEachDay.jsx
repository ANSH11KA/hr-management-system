import { dayMonth, weekday } from "./homeUtils";

// Present on the last 7 working days. Each column is a button that
// selects its day. One colour for now; when the API fills office and
// remote, each column stacks office (below) and remote (above) with a
// 2px gap, with no other change.
const PLOT = 120;

export default function PresentEachDay({ days = [], selected, onSelect }) {
  const max = Math.max(1, ...days.map((d) => d.present || 0));
  const split = days.some((d) => d.office !== null && d.office !== undefined);

  return (
    <div>
      <div
        role="group"
        aria-label={`Present each day: ${days.map((d) => `${weekday(d.date)} ${dayMonth(d.date)} ${d.present}`).join(", ")}`}
        className="grid items-end gap-2"
        style={{ gridTemplateColumns: `repeat(${Math.max(days.length, 1)}, minmax(0, 1fr))` }}
      >
        {days.map((d, i) => {
          const height = Math.round(((d.present || 0) / max) * PLOT);
          const isSelected = d.date === selected;
          const label = `${weekday(d.date)} ${dayMonth(d.date)}: ${d.present} present${split ? ` (office ${d.office}, remote ${d.remote})` : ""}`;
          return (
            <button
              key={d.date}
              type="button"
              onClick={() => onSelect?.(d.date)}
              aria-pressed={isSelected}
              aria-label={label}
              className="group relative flex min-w-0 flex-col items-center rounded-md px-0.5 pt-1 focus-visible:outline-2 focus-visible:outline-accent"
            >
              <span className="text-label font-semibold tabular-nums text-ink">{d.present}</span>
              <span className="flex w-full max-w-9 flex-col justify-end" style={{ height: PLOT }}>
                {split ? (
                  <span className="home-col flex flex-col gap-[2px]" style={{ height, animationDelay: `${i * 70}ms` }}>
                    <span className="rounded-t-[4px] bg-chart-late" style={{ flexGrow: d.remote || 0 }} />
                    <span className="bg-chart-ontime" style={{ flexGrow: d.office || 0 }} />
                  </span>
                ) : (
                  <span
                    className={`home-col block rounded-t-[4px] bg-chart-ontime ${isSelected ? "" : "opacity-80 group-hover:opacity-100"}`}
                    style={{ height, animationDelay: `${i * 70}ms` }}
                  />
                )}
              </span>
              <span className="mt-0 w-full border-t border-control" aria-hidden="true" />
              <span className={`mt-1 text-label ${isSelected ? "font-semibold text-accent" : "text-ink-muted"}`}>{weekday(d.date)}</span>
              <span className="text-label text-ink-muted">{dayMonth(d.date)}</span>
              <span
                role="tooltip"
                className="pointer-events-none absolute bottom-full z-10 mb-1 hidden w-max max-w-[230px] rounded-md bg-ink px-[9px] py-1.5 text-left text-label text-white group-hover:block group-focus-visible:block"
              >
                <span className="block font-semibold">{weekday(d.date)} {dayMonth(d.date)}: {d.present} present</span>
                {split && <span className="block">Office {d.office} · Remote {d.remote}</span>}
                <span className="block">Click to show this day</span>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
