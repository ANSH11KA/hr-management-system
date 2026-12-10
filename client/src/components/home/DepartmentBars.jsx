// Present by department for the selected day: label, a 10px track with
// the present share, and "11 of 13".
export default function DepartmentBars({ rows = [] }) {
  return (
    <ul
      className="space-y-2.5"
      aria-label={`Present by department: ${rows.map((r) => `${r.department} ${r.present} of ${r.total}`).join(", ")}`}
    >
      {rows.map((row) => {
        const share = row.total ? (row.present / row.total) * 100 : 0;
        return (
          <li key={row.department} className="grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)_auto] items-center gap-2.5">
            <span className="truncate text-ui text-ink" title={row.department}>
              {row.department}
            </span>
            <span className="h-2.5 overflow-hidden rounded-full bg-chart-track" aria-hidden="true">
              <span className="home-fill block h-full rounded-full bg-chart-ontime" style={{ width: `${share}%` }} />
            </span>
            <span className="whitespace-nowrap text-label tabular-nums text-ink-muted">
              {row.present} of {row.total}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
