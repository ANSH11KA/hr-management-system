import { TAGS } from "./calendarUtils";

// The selected day's items: one row each, with a type badge, the title and
// the time or due note.

export default function DayList({ items }) {
  if (!items.length) return <p className="text-label text-ink-muted">Nothing on the calendar for this day.</p>;
  return (
    <ul className="-mx-3 -my-3">
      {items.map((item) => (
        <li key={`${item.kind}-${item.id}`} className="flex items-start gap-2.5 border-b border-divider-row px-3 py-[9px] last:border-b-0">
          <span className={`badge shrink-0 ${TAGS[item.kind].className}`}>
            <span aria-hidden="true">{TAGS[item.kind].letter}</span>
            <span className="sr-only">{TAGS[item.kind].label}</span>
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-ui font-medium text-ink" title={item.title}>
              {item.important && <span className="badge badge-warn mr-1.5 align-middle">Important</span>}
              {item.title}
            </span>
            <span className="block text-label text-ink-muted">{item.note}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}
