import { useEffect, useMemo, useState } from "react";
import { RefreshCw, CircleAlert, FileText, CalendarDays } from "lucide-react";

import api, { errMsg } from "../api";
import { useAuth } from "../hooks/useAuth";
import { StatCard as Stat } from "../components/dashboard/StatCard";
import { SectionHeader } from "../components/dashboard/SectionHeader";
import { ListCard } from "../components/dashboard/ListCard";
import { ErrorState } from "../components/dashboard/ErrorState";
import { CalendarPanel } from "../components/dashboard/CalendarPanel";
import { AnnouncementBox } from "../components/dashboard/AnnouncementBox";
import { PeopleCards } from "../components/dashboard/PeopleCards";
import { AttendanceCards } from "../components/dashboard/AttendanceCards";
import { adminStats, managerStats } from "../components/dashboard/statConfig";
import { leaveRow, reportRow } from "../components/dashboard/listRows";

// ---------- main ----------
export default function Dashboard() {
  const { user } = useAuth();
  const role = user?.role;
  const admin = role === "admin", manager = role === "manager";

  const [d, setD] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [reloadKey, setReloadKey] = useState(0);
  const [announcements, setAnnouncements] = useState([]);
  const [annLoading, setAnnLoading] = useState(true);
  const [annError, setAnnError] = useState("");
  const [calOpen, setCalOpen] = useState(false);

  useEffect(() => {
    let ignore = false;
    (async () => {
      setLoading(true); setError("");
      try { const r = await api.get("/dashboard"); if (!ignore) setD(r.data); }
      catch (e) { if (!ignore) setError(errMsg(e)); }
      finally { if (!ignore) setLoading(false); }
    })();
    return () => { ignore = true; };
  }, [reloadKey]);

  // Announcements now load for every role (endpoint assumed to serve all roles).
  useEffect(() => {
    let ignore = false;
    (async () => {
      setAnnLoading(true); setAnnError("");
      try {
        const r = await api.get("/announcements/employee");
        if (!ignore) setAnnouncements(Array.isArray(r.data?.announcements) ? r.data.announcements : []);
      } catch (e) { if (!ignore) setAnnError(errMsg(e)); }
      finally { if (!ignore) setAnnLoading(false); }
    })();
    return () => { ignore = true; };
  }, [reloadKey]);

  const refresh = () => setReloadKey(k => k + 1);

  const calendarEvents = useMemo(() => [
    ...(d?.holidays || []).map(h => ({ type: "holiday", date: h.date, title: h.name || h.title })),
    ...(d?.meetings || []).map(m => ({ type: "meeting", date: m.date, title: m.title, time: m.time })),
    ...announcements.map(a => ({ type: "announcement", date: a.publishedAt || a.createdAt, title: a.title })),
  ], [d, announcements]);

  if (loading && !d) return <div className="h-96 animate-pulse rounded-xl bg-slate-100" />;
  if (error && !d) return <ErrorState message={error} onRetry={refresh} />;
  if (!d) return null;

  const stats = admin ? adminStats : manager ? managerStats : [];
  const title = admin ? "HR Dashboard" : manager ? "Manager Dashboard" : "My Workspace";
  const att = d.attendance, latestLeave = d.latestLeave;

  return (
    <div className="space-y-4 pb-8">

      <div className="flex flex-col gap-5 lg:flex-row lg:items-start">


        {/* LEFT: dashboard content */}
        <main className="min-w-0 flex-1 space-y-6">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h1 className="text-xl font-bold text-slate-900">{title}</h1>
              <p className="text-xs text-slate-500">
                {new Date().toLocaleDateString("en-IN", { weekday: "long", day: "2-digit", month: "long", year: "numeric", timeZone: "Asia/Kolkata" })}
              </p>
            </div>
            <button type="button" onClick={refresh} disabled={loading} className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-50">
              <RefreshCw size={14} className={loading ? "animate-spin" : ""} /> Refresh
            </button>
          </div>

          {error && <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-800">Dashboard refresh failed: {error}</div>}

          {/* announcements sit above the overview */}
          <AnnouncementBox items={announcements} loading={annLoading} error={annError} onRetry={refresh} />

          <section>
            <SectionHeader title="Celebrations & recognition" subtitle="Birthdays, anniversaries, new joinees and top performers." />
            <PeopleCards d={d} />
          </section>

          <section>
            <SectionHeader title={admin ? "Workforce overview" : manager ? "Team overview" : "My overview"} subtitle="Select a card to open its detailed page. Graphs show the last 7 days." />
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3 2xl:grid-cols-4">
              {stats.map(([label, key, icon, tone, to]) => (
                <Stat key={key} label={label} value={d[key]} icon={icon} tone={tone} to={to} trend={d.trends?.[key]} />
              ))}
              {!admin && !manager && (
                <>
                  <AttendanceCards att={att} />
                  <Stat label="Today's DAR" value={d.submittedDarToday ? "Submitted" : "Pending"} icon={FileText} tone={d.submittedDarToday ? "green" : "amber"} to="/reports" trend={d.trends?.dars} />
                  <Stat label="Latest leave" value={latestLeave?.status || "None"} icon={CalendarDays} tone="indigo" to="/leaves" trend={d.trends?.leaves} />
                </>
              )}
            </div>
          </section>

          {!admin && !manager && latestLeave?.reviewNote && (
            <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4">
              <CircleAlert size={18} className="mt-0.5 text-amber-600" />
              <div>
                <p className="text-sm font-semibold text-amber-900">HR review note</p>
                <p className="mt-1 text-sm text-amber-800">{latestLeave.reviewNote}</p>
                {latestLeave.reviewedBy?.name && <p className="mt-1 text-xs text-amber-700">Reviewed by {latestLeave.reviewedBy.name}</p>}
              </div>
            </div>
          )}

          <div className="grid gap-4 xl:grid-cols-2">
            <ListCard title={admin ? "Recent leave requests" : manager ? "Recent team leave requests" : "My recent leave requests"} subtitle="Latest leave applications" empty="No recent leave requests." items={d.recentLeaves || []} link="/leaves" render={leaveRow(admin || manager)} />
            <ListCard title={admin ? "Recent daily reports" : manager ? "Recent team reports" : "My recent daily reports"} subtitle="Latest report submissions" empty="No recent daily reports." items={d.recentReports || []} link="/reports" render={reportRow(admin || manager)} />
          </div>
        </main>

         {/* Right: calendar, grows to one third of the screen */}
        <aside className={`w-full shrink-0 transition-all duration-300 lg:sticky lg:top-24 ${calOpen ? "lg:w-1/3" : "lg:w-72"}`}>
          <CalendarPanel events={calendarEvents} expanded={calOpen} onToggle={() => setCalOpen(o => !o)} />
        </aside>
      </div>
    </div>
  );
}