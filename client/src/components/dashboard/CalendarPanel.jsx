import { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Maximize2, Minimize2, Flag, Video, Megaphone } from "lucide-react";
import { dayKey, fmtDate, pad } from "./utils";

const eventMeta = {
  holiday: { dot: "bg-rose-500", icon: Flag, label: "Holiday" },
  meeting: { dot: "bg-indigo-500", icon: Video, label: "Meeting" },
  announcement: { dot: "bg-amber-500", icon: Megaphone, label: "Announcement" },
};
const keyOf = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export function CalendarPanel({ events, expanded, onToggle }) {
  const todayKey = keyOf(new Date());
  const [cursor, setCursor] = useState(() => { const n = new Date(); return new Date(n.getFullYear(), n.getMonth(), 1); });
  const [selected, setSelected] = useState(todayKey);
  const y = cursor.getFullYear(), m = cursor.getMonth(), prefix = `${y}-${pad(m + 1)}`;

  const byDay = useMemo(() => {
    const map = {};
    events.forEach(e => { const k = dayKey(e.date); if (k) (map[k] = map[k] || []).push(e); });
    return map;
  }, [events]);

  const cells = [...Array(new Date(y, m, 1).getDay()).fill(null), ...Array.from({ length: new Date(y, m + 1, 0).getDate() }, (_, i) => i + 1)];
  const monthEvents = Object.keys(byDay).filter(k => k.startsWith(prefix)).sort().flatMap(k => byDay[k].map(e => ({ ...e, key: k })));
  const agenda = expanded ? monthEvents : (byDay[selected] || []).map(e => ({ ...e, key: selected }));
  const go = n => setCursor(new Date(y, m + n, 1));

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-sm font-bold text-slate-900">{cursor.toLocaleDateString("en-IN", { month: "long", year: "numeric" })}</h2>
        <div className="flex items-center gap-0.5">
          <button type="button" aria-label="Previous month" onClick={() => go(-1)} className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"><ChevronLeft size={16} /></button>
          <button type="button" onClick={() => { setCursor(new Date(new Date().getFullYear(), new Date().getMonth(), 1)); setSelected(todayKey); }} className="rounded-lg px-2 py-1 text-[11px] font-semibold text-indigo-600 hover:bg-indigo-50">Today</button>
          <button type="button" aria-label="Next month" onClick={() => go(1)} className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"><ChevronRight size={16} /></button>
          <button type="button" onClick={onToggle} aria-label={expanded ? "Collapse calendar" : "Expand calendar"} className="ml-1 hidden rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 lg:block">
            {expanded ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-7 text-center text-[10px] font-semibold uppercase tracking-wide text-slate-400">
        {["S", "M", "T", "W", "T", "F", "S"].map((d, i) => <span key={i} className="py-1">{d}</span>)}
      </div>

      <div className="grid grid-cols-7 gap-1">
        {cells.map((day, i) => {
          if (!day) return <span key={i} />;
          const k = `${prefix}-${pad(day)}`, evs = byDay[k] || [], weekend = [0, 6].includes((i) % 7);
          return (
            <div key={i} className="group relative">
              <button type="button" onClick={() => setSelected(k)}
                className={`flex ${expanded ? "aspect-[4/3]" : "aspect-square"} w-full flex-col items-center justify-center rounded-lg text-xs transition
                  ${selected === k ? "bg-indigo-600 font-semibold text-white" : k === todayKey ? "font-bold text-indigo-700 ring-1 ring-indigo-400" : weekend ? "text-slate-400 hover:bg-slate-100" : "text-slate-700 hover:bg-slate-100"}`}>
                {day}
                {evs.length > 0 && <span className="mt-0.5 flex gap-0.5">{[...new Set(evs.map(e => e.type))].map(t => <i key={t} className={`h-1 w-1 rounded-full ${selected === k ? "bg-white" : eventMeta[t].dot}`} />)}</span>}
              </button>
              {evs.length > 0 && (
                <div className="pointer-events-none invisible absolute left-1/2 top-full z-20 mt-1 w-44 -translate-x-1/2 rounded-lg bg-slate-900 p-2 text-[11px] text-white opacity-0 shadow-lg transition group-hover:visible group-hover:opacity-100">
                  {evs.map((e, j) => <p key={j} className="truncate">{eventMeta[e.type].label}: {e.title}</p>)}
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div className="mt-3 flex gap-3 text-[11px] text-slate-500">
        {Object.values(eventMeta).map(v => <span key={v.label} className="inline-flex items-center gap-1"><i className={`h-2 w-2 rounded-full ${v.dot}`} />{v.label}</span>)}
      </div>

      <div className="mt-3 border-t border-slate-100 pt-3">
        <p className="mb-2 text-xs font-semibold text-slate-700">{expanded ? "This month" : fmtDate(selected)}</p>
        {agenda.length === 0 ? <p className="text-xs text-slate-400">Nothing scheduled.</p> : (
          <ul className="max-h-60 space-y-2 overflow-y-auto">
            {agenda.map((e, i) => { const Icon = eventMeta[e.type].icon; return (
              <li key={i} className="flex items-start gap-2 text-xs text-slate-700">
                <span className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded ${eventMeta[e.type].dot} text-white`}><Icon size={11} /></span>
                <span className="min-w-0"><span className="font-semibold">{e.title}</span>{expanded && <span className="text-slate-400"> · {fmtDate(e.key)}</span>}{e.time && <span className="text-slate-400"> · {e.time}</span>}</span>
              </li>); })}
          </ul>
        )}
      </div>
    </section>
  );
}