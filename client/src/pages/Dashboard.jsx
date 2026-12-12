import { useEffect, useMemo, useState } from "react";
import { useOutletContext, Link } from "react-router-dom";
import {
  RefreshCw,
  FileText,
  CalendarDays,
  Clock,
  Coffee,
  Timer,
  UserPlus,
  Megaphone,
  Building2,
  ArrowLeftRight,
  ClipboardList,
  Award,
  ArrowUpRight,
  Wallet,
} from "lucide-react";

import api, { errMsg } from "../api";
import { useAuth } from "../hooks/useAuth";
import { can } from "../utils/access";
import { MAX_LUNCH_MINUTES, fmtTime, fmtDuration, liveLunch, liveWorking } from "../components/dashboard/utils";
import { StatCard } from "../components/dashboard/StatCard";
import { TrendChart } from "../components/dashboard/TrendChart";
import { SectionHeader } from "../components/dashboard/SectionHeader";
import { ListCard } from "../components/dashboard/ListCard";
import { ErrorState } from "../components/dashboard/ErrorState";
import { CalendarPanel } from "../components/dashboard/CalendarPanel";
import CelebrationsCard from "../components/celebrations/CelebrationsCard";
import RecognitionCard from "../components/celebrations/RecognitionCard";
import { adminStats, managerStats } from "../components/dashboard/statConfig";
import { leaveRow, reportRow } from "../components/dashboard/ListRows";
import WorkDashboard from "../components/dashboard/WorkDashboard";
import HomeOverview from "../components/home/HomeOverview";
import EmployeeHome from "../components/home/EmployeeHome";
import { canSeeHome, canSeeMyHome } from "../components/home/homeUtils";

const istDay = v => new Date(v).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

// Quick actions by the dashboard's view (organisation, team or own; the
// server picks it from the attendance permissions: d.role), each shown only
// with its permission. A view with none of its actions held (e.g. a
// read-only organisation-wide role) falls back to the personal ones.
const quickActions = {
  hr: [
    { label: "Add Employee", description: "Create a new employee profile", to: "/employees", icon: UserPlus, permission: "employee.create" },
    { label: "Create Announcement", description: "Publish a company announcement", to: "/announcements", icon: Megaphone, permission: "announcement.manage" },
    { label: "Manage Organization", description: "Configure departments and locations", to: "/organization/company", icon: Building2, permission: "organization.company.manage" },
    { label: "Review Transfers", description: "Manage employee transfers", to: "/organization/transfers", icon: ArrowLeftRight, permission: "organization.transfer.manage" },
  ],
  manager: [
    { label: "Assign Tasks", description: "Create and assign team tasks", to: "/tasks", icon: ClipboardList, permission: "task_assignment.assign" },
    { label: "Review Leaves", description: "Review team leave requests", to: "/leaves", icon: CalendarDays, permission: "leave.review" },
    { label: "Review Reports", description: "Review daily activity reports", to: "/reports", icon: FileText, permission: "dar.review" },
    { label: "Team Performance", description: "Review team performance", to: "/manager-performance", icon: Award, permission: "performance.team.read" },
  ],
  employee: [
    { label: "My Attendance", description: "Check your attendance", to: "/attendance", icon: Clock, permission: "attendance.own.read" },
    { label: "Apply Leave", description: "Submit a leave request", to: "/leaves", icon: CalendarDays, permission: "leave.apply" },
    { label: "Submit Daily Report", description: "Submit your daily activity report", to: "/reports", icon: FileText, permission: "dar.create" },
    { label: "View Payroll", description: "View your salary details", to: "/my-payroll", icon: Wallet, permission: "payroll.own.read" },
  ],
};


// Employee cards are built from today's attendance so they update live.
const employeeStats = (d, now) => {
  const a = d.attendance, leave = d.latestLeave;
  const work = liveWorking(a, now), lunch = liveLunch(a, now);
  const running = Boolean(a?.lunchOutAt) && !a?.lunchInAt;
  const status = !a ? "Not marked" : a.status === "Absent" ? "Absent" : a.status === "Half Day" ? "Half day" : a.checkOutAt ? "Completed" : running ? "On lunch" : "Working";
  return [
    { label: "Attendance", value: status, icon: Clock, tone: status === "Absent" ? "red" : "green", to: "/attendance", trend: d.trends?.workHours, description: `In ${fmtTime(a?.checkInAt)} · Out ${fmtTime(a?.checkOutAt)}${a?.isLate ? " · Late" : ""}` },
    { label: "Working hours", value: work != null ? fmtDuration(work) : "-", icon: Timer, tone: "indigo", to: "/attendance", trend: d.trends?.workHours, description: "Time worked today, lunch excluded. Updates every minute." },
    { label: "Lunch", value: lunch != null ? fmtDuration(lunch) : "Not started", icon: Coffee, tone: lunch > MAX_LUNCH_MINUTES ? "red" : "sky", to: "/attendance", description: `Out ${fmtTime(a?.lunchOutAt)} · In ${fmtTime(a?.lunchInAt)}${lunch > MAX_LUNCH_MINUTES ? " · over 1 hour" : ""}` },
    { label: "Today's DAR", value: d.submittedDarToday ? "Submitted" : "Pending", icon: FileText, tone: d.submittedDarToday ? "green" : "amber", to: "/reports", trend: d.trends?.dars, description: "Your daily activity report for today." },
    { label: "Latest leave", value: leave?.status || "None", icon: CalendarDays, tone: "violet", to: "/leaves", description: leave ? `${leave.leaveType || "Leave"} · ${leave.startDate ? String(leave.startDate).slice(0, 10) : ""}${leave.reviewNote ? ` · Note: ${leave.reviewNote}` : ""}` : "You have not applied for leave yet." },
  ];
};

export default function Dashboard() {
  const { user } = useAuth();
  const { announcements = [], refreshAnnouncements } = useOutletContext() || {};
  const [d, setD] = useState(null);
  // The server picks the view from the attendance scope (permissions).
  const admin = d?.role === "hr", manager = d?.role === "manager";
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [reloadKey, setReloadKey] = useState(0);
  const [calOpen, setCalOpen] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [work, setWork] = useState({ data: null, error: "" });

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

  // Keep employee working hours / lunch timers live.
  useEffect(() => {
    if (admin || manager) return;
    const id = setInterval(() => setNow(Date.now()), 60000);
    return () => clearInterval(id);
  }, [admin, manager]);

  const refresh = () => { setReloadKey(k => k + 1); refreshAnnouncements?.(); };

  const events = useMemo(() => [
    ...(d?.holidays || []).map(h => ({ type: "holiday", date: h.date, title: h.name || h.title })),
    ...(d?.meetings || []).map(m => ({ type: "meeting", date: m.date, title: m.title, time: m.time })),
    ...announcements.map(a => ({ type: "announcement", date: istDay(a.publishedAt || a.createdAt), title: a.title })),
  ], [d, announcements]);

  if (loading && !d) return <div className="h-96 animate-pulse rounded-xl bg-slate-100" />;
  if (error && !d) return <ErrorState message={error} onRetry={refresh} />;
  if (!d) return null;

  const t = d.trends || {};
  const cards = admin || manager
    ? (admin ? adminStats : managerStats).map(([label, key, icon, tone, to, description]) => ({ label, value: d[key], icon, tone, to, trend: t[key], description }))
    : employeeStats(d, now);

  const darIn = t.darsToday || t.darsSubmittedToday, darOut = t.darsMissing || t.darsMissingToday;
  const charts = admin || manager
    ? [
        { title: "Attendance · last 7 days", series: [{ name: "Present", color: "#10b981", values: t.presentToday }, { name: "Absent", color: "#f43f5e", values: t.absentToday }, { name: "On leave", color: "#0ea5e9", values: t.onLeaveToday }] },
        { title: "Daily reports · last 7 days", series: [{ name: "Submitted", color: "#6366f1", values: darIn }, { name: "Missing", color: "#f59e0b", values: darOut }] },
      ]
    : [{ title: "Hours worked · last 7 days", series: [{ name: "Hours", color: "#6366f1", values: t.workHours }] }];

  const held = (list) => list.filter((action) => can(user, action.permission));
  const viewActions = held(quickActions[admin ? "hr" : manager ? "manager" : "employee"]);
  const actions = viewActions.length ? viewActions : held(quickActions.employee);

  const who = admin || manager;
  const showHome = who && canSeeHome(user);
  const showMine = !who && canSeeMyHome(user);
  return (
    <div className="space-y-5">
    {/* New Home dashboard (docs/HOME_DASHBOARD.md): HR and managers get the
        organisation or team version, employees their own (part D). Both have
        their own month calendar, so the old calendar panel is shown only
        without them. */}
    {showHome && <HomeOverview dashboard={d} work={work.data} workError={work.error} />}
    {showMine && <EmployeeHome work={work.data} workError={work.error} />}
    {/* Celebrations and awards, for everyone signed in (they replace the
        old People cards, whose data the server never sent). */}
    <div className="grid gap-3 lg:grid-cols-2">
      <CelebrationsCard />
      <RecognitionCard />
    </div>
    <div className="flex flex-col gap-5 lg:flex-row lg:items-start">
      {!showHome && !showMine && (
        <aside className={`w-full shrink-0 transition-all duration-300 lg:sticky lg:top-0 ${calOpen ? "lg:w-1/3" : "lg:w-72"}`}>
          <CalendarPanel events={events} expanded={calOpen} onToggle={() => setCalOpen(o => !o)} />
        </aside>
      )}

      <div className="min-w-0 flex-1 space-y-5">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h1 className="text-lg font-bold text-slate-900">{admin ? "HR Dashboard" : manager ? "Manager Dashboard" : "My Dashboard"}</h1>
            <p className="text-xs text-slate-500">{new Date().toLocaleDateString("en-IN", { weekday: "long", day: "2-digit", month: "long", year: "numeric", timeZone: "Asia/Kolkata" })}</p>
          </div>
          <button type="button" onClick={refresh} disabled={loading} className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-50">
            <RefreshCw size={14} className={loading ? "animate-spin" : ""} /> Refresh
          </button>
        </div>

        {error && <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-800">Dashboard refresh failed: {error}</div>}

        <section>
          <SectionHeader title="Summary" subtitle="Hover a card for details, click it to open the full page." />
          <div className="number-cards">
            {cards.map(c => <StatCard key={c.label} {...c} />)}
          </div>
        </section>

        <WorkDashboard reloadKey={reloadKey} onData={setWork} />

{actions.length > 0 && (
  <section>
    <SectionHeader
      title="Quick Actions"
      subtitle="Shortcuts to the tasks available to your role and permissions."
    />

    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {actions.map((action) => {
        const Icon = action.icon;

        return (
          <Link
            key={action.to}
            to={action.to}
            className="group flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-4 transition hover:border-indigo-300 hover:bg-indigo-50/40"
          >
            <div className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-indigo-50 text-indigo-600">
              <Icon size={19} />
            </div>

            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-slate-800">
                {action.label}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                {action.description}
              </p>
            </div>

            <ArrowUpRight
              size={16}
              className="shrink-0 text-slate-400 transition group-hover:text-indigo-600"
            />
          </Link>
        );
      })}
    </div>
  </section>
)}

        <section className={`grid gap-4 ${charts.length > 1 ? "xl:grid-cols-2" : ""}`}>
          {charts.map(c => <TrendChart key={c.title} labels={t.dates || []} {...c} />)}
        </section>

        <div className="grid gap-4 xl:grid-cols-2">
          <ListCard title={who ? "Recent leave requests" : "My recent leaves"} empty="No recent leave requests." items={d.recentLeaves || []} link="/leaves" render={leaveRow(who)} />
          <ListCard title={who ? "Recent daily reports" : "My recent reports"} empty="No recent daily reports." items={d.recentReports || []} link="/reports" render={reportRow(who)} />
        </div>
      </div>
    </div>
    </div>
  );
}