import { useState } from "react";
import { Link } from "react-router-dom";
import { Megaphone } from "lucide-react";

const order = { Urgent: 1, High: 2, Normal: 3 };
const short = (t) => String(t || "").replace(/\s+/g, " ").slice(0, 90);

// Announcement strip above the whole app (UI redesign spec, Shell 1):
// active announcements scroll right to left, one pass in 45s; hovering or
// ticking Pause stops them; no movement under prefers-reduced-motion.
// Hidden when there are none. `to` is the announcements page the user can
// open (none: the label is plain text).
export function AnnouncementStrip({ items = [], to }) {
  const [paused, setPaused] = useState(false);
  if (!items.length) return null;

  const sorted = [...items].sort((a, b) => (order[a.priority] || 9) - (order[b.priority] || 9));
  const label = (
    <>
      <Megaphone size={15} strokeWidth={1.8} aria-hidden="true" />
      Announcements
    </>
  );

  return (
    <section aria-label="Announcements" className="group/strip flex h-8 flex-none items-center gap-3 border-b border-line bg-surface px-4">
      {to ? (
        <Link to={to} className="inline-flex shrink-0 items-center gap-1.5 text-label font-bold text-accent hover:text-accent-hover">{label}</Link>
      ) : (
        <span className="inline-flex shrink-0 items-center gap-1.5 text-label font-bold text-accent">{label}</span>
      )}

      <div className="min-w-0 flex-1 overflow-hidden whitespace-nowrap">
        <div
          className={`inline-flex gap-14 pl-[100%] animate-strip group-hover/strip:[animation-play-state:paused] motion-reduce:animate-none motion-reduce:pl-0 ${paused ? "[animation-play-state:paused]" : ""}`}
        >
          {sorted.map((a) => (
            <span key={a._id} className="inline-flex items-center gap-2 text-ui text-ink">
              {a.important && <span className="badge badge-warn">Important</span>}
              <b className="font-semibold">{a.title}</b>
              <span className="text-ink-muted">– {short(a.description)}</span>
            </span>
          ))}
        </div>
      </div>

      <label className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 text-label font-medium text-ink-label">
        <input type="checkbox" checked={paused} onChange={(e) => setPaused(e.target.checked)} />
        Pause
      </label>
    </section>
  );
}
