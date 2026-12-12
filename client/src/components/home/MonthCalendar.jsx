import { ChevronLeft, ChevronRight } from "lucide-react";

import { TAGS, kindsByDay, shiftMonth } from "./calendarUtils";

// Month calendar of the Home dashboard. Each day: its number, the present
// count for past days (small, muted), and one lettered tag per kind of
// item (H holiday, A announcement, T important task, B birthday, W work
// anniversary); the letter carries
// the meaning, never the colour alone. Today: accent border. Selected day:
// soft accent background and a dark ring. Every day is a button.
const ORDER = ["holiday", "announcement", "task", "meeting", "birthday", "anniversary"];
const WEEK = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

const pad = (n) => String(n).padStart(2, "0");
const daysIn = (month) => {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
};
// Monday-first column of the 1st.
const firstColumn = (month) => {
  const [y, m] = month.split("-").map(Number);
  return (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7;
};
const monthName = (month) => {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });
};


// notes: optional { "YYYY-MM-DD": short text } shown instead of the present
// count (the employee version shows their own status); noteLegend explains it.
export default function MonthCalendar({ month, onMonth, calendar, today, selected, onSelect, notes, noteLegend }) {
  const kinds = kindsByDay(calendar);
  const present = calendar?.presentByDate || {};
  const total = daysIn(month);
  const lead = firstColumn(month);

  const cells = [];
  for (let i = 0; i < lead; i += 1) cells.push(<div key={`lead-${i}`} aria-hidden="true" />);
  for (let day = 1; day <= total; day += 1) {
    const date = `${month}-${pad(day)}`;
    const dayKinds = ORDER.filter((kind) => kinds[date]?.[kind]);
    const note = notes ? notes[date] : undefined;
    const count = notes ? undefined : date <= today ? present[date] : undefined;
    const isToday = date === today;
    const isSelected = date === selected;
    const label = [
      new Date(`${date}T12:00:00Z`).toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }),
      isToday ? "today" : "",
      count !== undefined ? `${count} present` : "",
      note || "",
      ...dayKinds.map((kind) => `${kinds[date][kind]} ${TAGS[kind].label.toLowerCase()}${kinds[date][kind] > 1 ? "s" : ""}`),
    ]
      .filter(Boolean)
      .join(", ");
    cells.push(
      <button
        key={date}
        type="button"
        onClick={() => onSelect(date)}
        aria-pressed={isSelected}
        aria-current={isToday ? "date" : undefined}
        aria-label={label}
        className={[
          "flex min-h-14 min-w-0 flex-col items-start rounded-md border p-1 text-left transition-colors",
          isSelected ? "bg-accent-soft ring-2 ring-ink" : "hover:bg-surface-subtle",
          isToday ? "border-accent" : "border-divider",
        ].join(" ")}
      >
        <span className={`text-label leading-4 ${isToday ? "font-bold text-accent" : "font-semibold text-ink"}`}>{day}</span>
        {count !== undefined && <span className="text-[11px] leading-[14px] text-ink-muted">{count}</span>}
        {note && <span className="max-w-full truncate text-[11px] leading-[14px] text-ink-muted">{note}</span>}
        {dayKinds.length > 0 && (
          <span className="mt-auto flex flex-wrap gap-0.5" aria-hidden="true">
            {dayKinds.map((kind) => (
              <span key={kind} className={`grid h-4 min-w-4 place-items-center rounded-[3px] px-0.5 text-[10px] font-bold leading-none ${TAGS[kind].className}`}>
                {TAGS[kind].letter}
              </span>
            ))}
          </span>
        )}
      </button>
    );
  }

  return (
    <div>
      <div className="mb-2 flex items-center justify-between gap-2">
        <button type="button" onClick={() => onMonth(shiftMonth(month, -1))} className="btn-secondary btn-sm" aria-label="Previous month">
          <ChevronLeft size={14} aria-hidden="true" />
        </button>
        <span className="text-ui font-semibold text-ink" aria-live="polite">
          {monthName(month)}
        </span>
        <button type="button" onClick={() => onMonth(shiftMonth(month, 1))} className="btn-secondary btn-sm" aria-label="Next month">
          <ChevronRight size={14} aria-hidden="true" />
        </button>
      </div>
      <div className="grid grid-cols-7 gap-1">
        {WEEK.map((name) => (
          <span key={name} className="pb-0.5 text-center text-[11px] font-semibold text-ink-muted" aria-hidden="true">
            {name}
          </span>
        ))}
        {cells}
      </div>
      <p className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-ink-muted">
        {["holiday", "announcement", "task", "birthday", "anniversary"].map((kind) => (
          <span key={kind} className="flex items-center gap-1">
            <span className={`grid h-4 min-w-4 place-items-center rounded-[3px] px-0.5 text-[10px] font-bold ${TAGS[kind].className}`} aria-hidden="true">
              {TAGS[kind].letter}
            </span>
            {TAGS[kind].label}
          </span>
        ))}
        <span>{noteLegend || "Small number: present that day"}</span>
      </p>
    </div>
  );
}
