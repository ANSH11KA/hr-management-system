import { Megaphone, AlertTriangle, CircleAlert, Bell, CalendarCheck } from "lucide-react";
import { fmtDate, priorityOrder, priorityStyle } from "./utils";

export function AnnouncementBox({ items, loading, error, onRetry }) {
  const sorted = [...items].sort((a, b) => (priorityOrder[a.priority] || 99) - (priorityOrder[b.priority] || 99));
  const urgent = items.filter(i => i.priority === "Urgent").length;
  return (
    <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
      <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-4 py-3">
        <div className="flex items-center gap-2">
          <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600"><Megaphone size={18} /></span>
          <div>
            <h2 className="text-sm font-bold text-slate-900">Announcements</h2>
            <p className="text-xs text-slate-500">Important updates and notices from HR.</p>
          </div>
        </div>
        {!loading && urgent > 0 && (
          <span className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-semibold text-rose-700"><AlertTriangle size={12} />{urgent} urgent</span>
        )}
      </div>
      <div className="max-h-72 space-y-2 overflow-y-auto p-4">
        {loading ? (
          <div className="h-16 animate-pulse rounded-lg bg-slate-100" />
        ) : error ? (
          <div className="flex items-center justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
            <span>Unable to load announcements: {error}</span>
            <button type="button" onClick={onRetry} className="rounded bg-rose-600 px-2.5 py-1.5 font-semibold text-white">Retry</button>
          </div>
        ) : sorted.length === 0 ? (
          <div className="flex flex-col items-center py-6 text-center">
            <Bell size={20} className="text-slate-400" />
            <p className="mt-2 text-sm font-semibold text-slate-700">No announcements right now</p>
            <p className="text-xs text-slate-500">New announcements from HR will appear here.</p>
          </div>
        ) : sorted.map(a => {
          const s = priorityStyle(a.priority);
          return (
            <article key={a._id} className={`rounded-lg border border-slate-200 border-l-4 ${s.border} p-3`}>
              <div className="flex items-start gap-3">
                <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${s.icon}`}>
                  {a.priority === "Urgent" ? <AlertTriangle size={16} /> : <Megaphone size={16} />}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="break-words text-sm font-bold text-slate-900">{a.title}</h3>
                    <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${s.badge}`}>{a.priority || "Normal"}</span>
                  </div>
                  <p className="mt-1 whitespace-pre-line break-words text-xs leading-5 text-slate-600">{a.description}</p>
                  <p className="mt-2 inline-flex items-center gap-1 text-[11px] text-slate-400">
                    <CalendarCheck size={12} />{fmtDate(a.publishedAt || a.createdAt)}{a.expiresAt && ` · valid until ${fmtDate(a.expiresAt)}`}
                  </p>
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}