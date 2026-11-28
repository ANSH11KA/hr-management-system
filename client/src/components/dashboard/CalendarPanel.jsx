import { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Maximize2, Minimize2, Flag, Video, Megaphone } from "lucide-react";
import { dayKey, fmtDate, pad } from "./utils";

const eventMeta = {
  holiday: { dot: "bg-rose-500", icon: Flag, label: "Holiday" },
  meeting: { dot: "bg-indigo-500", icon: Video, label: "Meeting" },
  announcement: { dot: "bg-amber-500", icon: Megaphone, label: "Announcement" },
};

export function CalendarPanel({ events, expanded, onToggle }) {
  const [cursor, setCursor] = useState(() => { const n = new Date(); return new Date(n.getFullYear(), n.getMonth(), 1); });
  const [selected, setSelected] = useState(dayKey(new Date().toISOString()));
  const y = cursor.getFullYear(), m = cursor.getMonth();
  const today = `${new Date().getFullYear()}-${pad(new Date().getMonth() + 1)}-${pad(new Date().getDate())}`;

  const byDay = useMemo(() => {
    const map = {};
    events.forEach(e => { const k = dayKey(e.date); if (k) (map[k] = map[k] || []).push(e); });
    return map;
  }, [events]);

  const cells = [...Array(new Date(y, m, 1).getDay()).fill(null), ...Array.from({ length: new Date(y, m + 1, 0).getDate() }, (_, i) => i + 1)];
  const monthPrefix = `${y}-${pad(m + 1)}`;
  const monthEvents = Object.keys(byDay).filter(k => k.startsWith(monthPrefix)).sort().flatMap(k => byDay[k].map(e => ({ ...e, key: k })));
  const shown = byDay[selected] || [];

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-sm font-bold text-slate-900">Calendar</h2>
        <button type="button" onClick={onToggle} aria-label={expanded ? "Collapse calendar" : "Expand calendar"}
          className="hidden rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 lg:block">
          {expanded ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
        </button>
      </div>

      <div className="mb-2 flex items-center justify-between">
        <button type="button" aria-label="Previous month" onClick={() => setCursor(new Date(y, m - 1, 1))} className="rounded p-1 hover:bg-slate-100"><ChevronLeft size={16} /></button>
        <p className="text-sm font-semibold text-slate-800">{cursor.toLocaleDateString("en-IN", { month: "long", year: "numeric" })}</p>
        <button type="button" aria-label="Next month" onClick={() => setCursor(new Date(y, m + 1, 1))} className="rounded p-1 hover:bg-slate-100"><ChevronRight size={16} /></button>
      </div>

      <div className="grid grid-cols-7 gap-1 text-center text-[11px] text-slate-400">
        {["S", "M", "T", "W", "T", "F", "S"].map((d, i) => <span key={i}>{d}</span>)}
      </div>

      <div className="mt-1 grid grid-cols-7 gap-1">
        {cells.map((day, i) => {
          if (!day) return <span key={i} />;
          const k = `${monthPrefix}-${pad(day)}`;
          const evs = byDay[k] || [];
          return (
            <div key={i} className="group relative">
              <button type="button" onClick={() => setSelected(k)}
                className={`flex ${expanded ? "h-12" : "h-9"} w-full flex-col items-center justify-center rounded-lg text-xs transition
                  ${selected === k ? "bg-indigo-600 text-white" : k === today ? "bg-indigo-50 font-bold text-indigo-700" : "text-slate-700 hover:bg-slate-100"}`}>
                {day}
                {evs.length > 0 && (
                  <span className="mt-0.5 flex gap-0.5">
                    {[...new Set(evs.map(e => e.type))].map(t => <i key={t} className={`h-1.5 w-1.5 rounded-full ${eventMeta[t].dot}`} />)}
                  </span>
                )}
              </button>
              {evs.length > 0 && (
                <div className="pointer-events-none absolute left-1/2 top-full z-20 mt-1 hidden w-44 -translate-x-1/2 rounded-lg bg-slate-900 p-2 text-[11px] text-white shadow-lg group-hover:block">
                  {evs.map((e, j) => <p key={j} className="truncate">{eventMeta[e.type].label}: {e.title}</p>)}
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div className="mt-3 flex flex-wrap gap-3 text-[11px] text-slate-500">
        {Object.entries(eventMeta).map(([k, v]) => <span key={k} className="inline-flex items-center gap-1"><i className={`h-2 w-2 rounded-full ${v.dot}`} />{v.label}</span>)}
      </div>

      <div className="mt-3 border-t border-slate-100 pt-3">
        <p className="mb-2 text-xs font-semibold text-slate-700">{expanded ? `Events in ${cursor.toLocaleDateString("en-IN", { month: "long" })}` : fmtDate(selected)}</p>
        {(expanded ? monthEvents : shown).length === 0 ? (
          <p className="text-xs text-slate-400">Nothing scheduled.</p>
        ) : (
          <ul className="space-y-2">
            {(expanded ? monthEvents : shown).map((e, i) => {
              const Icon = eventMeta[e.type].icon;
              return (
                <li key={i} className="flex items-start gap-2 text-xs text-slate-700">
                  <Icon size={14} className="mt-0.5 shrink-0 text-slate-400" />
                  <span className="min-w-0"><span className="font-semibold">{e.title}</span>{expanded && <span className="text-slate-400"> · {fmtDate(e.date)}</span>}{e.time && <span className="text-slate-400"> · {e.time}</span>}</span>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}