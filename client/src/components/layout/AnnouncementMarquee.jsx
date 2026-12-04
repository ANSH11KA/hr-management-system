import { Megaphone } from "lucide-react";

const order = { Urgent: 1, High: 2, Normal: 3 };
const dot = p => (p === "Urgent" ? "bg-rose-500" : p === "High" ? "bg-amber-500" : "bg-indigo-500");
const short = t => String(t || "").replace(/\s+/g, " ").slice(0, 90);

// Scrolling announcement bar for the header. Hover pauses it and opens the full list.
export function AnnouncementMarquee({ items = [] }) {
  if (!items.length) {
    return (
      <div className="flex min-w-0 flex-1 items-center gap-2 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-400">
        <Megaphone size={15} /> No announcements right now
      </div>
    );
  }
  const sorted = [...items].sort((a, b) => (order[a.priority] || 9) - (order[b.priority] || 9));
  const row = sorted.map(a => (
    <span key={a._id} className="mx-6 inline-flex items-center gap-2 text-sm text-slate-700">
      <i className={`h-2 w-2 rounded-full ${dot(a.priority)}`} />
      <b className="font-semibold">{a.title}</b>
      <span className="text-slate-500">– {short(a.description)}</span>
    </span>
  ));

  return (
    <div className="hrms-marq relative min-w-0 flex-1">
      <style>{`
        @keyframes hrms-marquee{from{transform:translateX(0)}to{transform:translateX(-50%)}}
        .hrms-track{animation:hrms-marquee ${Math.max(25, sorted.length * 14)}s linear infinite}
        .hrms-marq:hover .hrms-track{animation-play-state:paused}
        @media (prefers-reduced-motion:reduce){.hrms-track{animation:none}}
      `}</style>

      <div className="flex items-center gap-2 overflow-hidden rounded-lg bg-indigo-50/70 px-3 py-2">
        <Megaphone size={15} className="shrink-0 text-indigo-600" />
        <div className="min-w-0 flex-1 overflow-hidden whitespace-nowrap">
          <div className="hrms-track inline-block">{row}{row}</div>
        </div>
      </div>

      <div className="invisible absolute inset-x-0 top-full z-40 mt-2 max-h-80 space-y-1 overflow-y-auto rounded-xl border border-slate-200 bg-white p-2 opacity-0 shadow-xl transition hrms-marq-pop">
        <style>{`.hrms-marq:hover .hrms-marq-pop{visibility:visible;opacity:1}`}</style>
        {sorted.map(a => (
          <div key={a._id} className="rounded-lg p-2 hover:bg-slate-50">
            <p className="flex items-center gap-2 text-sm font-semibold text-slate-800">
              <i className={`h-2 w-2 rounded-full ${dot(a.priority)}`} />{a.title}
              <span className="ml-auto text-[11px] font-normal text-slate-400">
                {new Date(a.publishedAt || a.createdAt).toLocaleDateString("en-IN", { day: "2-digit", month: "short" })}
              </span>
            </p>
            <p className="mt-1 whitespace-pre-line text-xs leading-5 text-slate-600">{a.description}</p>
          </div>
        ))}
      </div>
    </div>
  );
}