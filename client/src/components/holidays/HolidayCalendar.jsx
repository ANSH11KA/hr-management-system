// A year of holidays as twelve month grids (Monday first). A date with a
// holiday is marked; optional holidays are outlined, and filled once
// chosen. Each month lists its holidays under the grid. Weekly offs differ
// by company, so only Sundays are shaded, as a guide.
//
// items: holidays as GET /holidays returns them ({ _id, date, name, type,
//   isActive, chosen? })

const MONTHS = Array.from({ length: 12 }, (_, index) => index);
const WEEKDAYS = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];

const pad = (value) => String(value).padStart(2, "0");
const monthName = (year, month) =>
  new Intl.DateTimeFormat("en-IN", { month: "long", timeZone: "UTC" }).format(new Date(Date.UTC(year, month, 1)));

// Cells of a month: leading blanks to Monday, then 1..last day.
const monthCells = (year, month) => {
  const first = new Date(Date.UTC(year, month, 1)).getUTCDay(); // 0 = Sunday
  const lead = (first + 6) % 7;
  const days = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return [...Array.from({ length: lead }, () => null), ...Array.from({ length: days }, (_, index) => index + 1)];
};

const dayTone = (holidays) => {
  if (!holidays.length) return "";
  const regular = holidays.filter((item) => item.type !== "Optional");
  if (regular.length) return "bg-indigo-600 font-semibold text-white";
  if (holidays.some((item) => item.chosen)) return "bg-emerald-600 font-semibold text-white";
  return "font-semibold text-emerald-700 ring-2 ring-inset ring-emerald-400";
};

export default function HolidayCalendar({ year, items, today }) {
  const active = items.filter((item) => item.isActive !== false);
  const byDate = new Map();
  for (const item of active) byDate.set(item.date, [...(byDate.get(item.date) || []), item]);

  return (
    <div>
      <p className="mb-4 flex flex-wrap gap-4 text-xs text-slate-600">
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-3 w-3 rounded bg-indigo-600" aria-hidden="true" /> Holiday
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-3 w-3 rounded ring-2 ring-inset ring-emerald-400" aria-hidden="true" /> Optional
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-3 w-3 rounded bg-emerald-600" aria-hidden="true" /> Optional, chosen
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-3 w-3 rounded bg-slate-100" aria-hidden="true" /> Sunday
        </span>
      </p>
      <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {MONTHS.map((month) => {
          const prefix = `${year}-${pad(month + 1)}-`;
          const monthHolidays = active.filter((item) => item.date.startsWith(prefix));
          return (
            <section key={month} className="rounded-xl border border-slate-200 p-3" aria-label={`${monthName(year, month)} ${year}`}>
              <h3 className="mb-2 text-sm font-semibold text-slate-800">{monthName(year, month)}</h3>
              <div className="grid grid-cols-7 gap-0.5 text-center text-xs" role="grid">
                {WEEKDAYS.map((day) => (
                  <span key={day} className="py-1 font-semibold text-slate-400" role="columnheader">
                    {day}
                  </span>
                ))}
                {monthCells(year, month).map((day, index) => {
                  if (!day) return <span key={`blank-${index}`} />;
                  const date = `${prefix}${pad(day)}`;
                  const holidays = byDate.get(date) || [];
                  const sunday = index % 7 === 6;
                  const title = holidays.map((item) => `${item.name}${item.type === "Optional" ? (item.chosen ? " (optional, chosen)" : " (optional)") : ""}`).join(", ");
                  return (
                    <span
                      key={date}
                      role="gridcell"
                      title={title || undefined}
                      aria-label={title ? `${day}: ${title}` : undefined}
                      className={`rounded-md py-1 ${dayTone(holidays) || (sunday ? "bg-slate-100 text-slate-500" : "text-slate-700")} ${
                        date === today ? "outline outline-2 outline-offset-1 outline-amber-400" : ""
                      }`}
                    >
                      {day}
                    </span>
                  );
                })}
              </div>
              {monthHolidays.length > 0 && (
                <ul className="mt-2 space-y-0.5 text-xs text-slate-600">
                  {monthHolidays.map((item) => (
                    <li key={item._id}>
                      <span className="font-semibold text-slate-800">{Number(item.date.slice(8))}</span> {item.name}
                      {item.type === "Optional" && <span className="text-emerald-700"> · optional{item.chosen ? ", chosen" : ""}</span>}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}
