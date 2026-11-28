import { useEffect, useState } from "react";
import { NavLink, Outlet, useNavigate } from "react-router-dom";
import {
  LayoutDashboard, Users, Clock, FileText, CalendarDays, User, LogOut, Menu, X,
  ClipboardCheck, ClipboardList, Wallet, ReceiptText, Bell, CheckCheck,
  AlertTriangle, RefreshCw, Check, Megaphone, BookOpen, Award,
} from "lucide-react";

import { useAuth } from "../hooks/useAuth";
import api from "../api";

const adminLinks = [
  ["/", "Dashboard", LayoutDashboard],
  ["/employees", "Employees", Users],
  ["/tasks", "All Tasks", ClipboardList],
  ["/attendance", "Attendance", Clock],
  ["/reports", "Daily Reports", FileText],
  ["/leaves", "Leave Requests", CalendarDays],
  ["/payroll", "Payroll Management", Wallet],
  ["/announcements", "Announcements", Megaphone],
  ["/policies", "Company Policies", FileText],
  ["/hr-performance", "Performance Management", Award],
];
const managerLinks = [
  ["/", "Dashboard", LayoutDashboard],
  ["/tasks", "Team Tasks", ClipboardList],
  ["/attendance", "Team Attendance", Clock],
  ["/reports", "Review Daily Reports", ClipboardCheck],
  ["/leaves", "Team Leave Requests", CalendarDays],
  ["/manager-performance", "Daily Performance", Award],
  ["/profile", "Profile", User],
];
const empLinks = [
  ["/", "Dashboard", LayoutDashboard],
  ["/tasks", "My Tasks", ClipboardList],
  ["/attendance", "My Attendance", Clock],
  ["/reports", "My Reports", FileText],
  ["/leaves", "My Leaves", CalendarDays],
  ["/my-payroll", "My Payroll", ReceiptText],
  ["/profile", "Profile", User],
  ["/company-policies", "Company Policies", BookOpen],
  ["/my-performance", "My Performance", Award],
];

const roleLabel = { admin: "HR / Admin", manager: "Manager", employee: "Employee" };

const formatDate = d => (d ? new Date(d).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) : "-");
const formatTime = d => (d ? new Date(d).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: true }) : "-");

// ---------- the only place the logged-in user's details appear ----------
function UserBadge({ user }) {
  const initials = (user.name || "User").split(" ").filter(Boolean).map(w => w[0]).slice(0, 2).join("").toUpperCase();
  const designation = user.designation || user.employee?.designation || "Designation not set";
  return (
    <div className="flex min-w-0 items-center gap-3">
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-indigo-100 text-sm font-bold text-indigo-700">{initials}</span>
      <div className="min-w-0 leading-tight">
        <p className="truncate text-sm font-bold text-slate-900">{user.name || "User"}</p>
        <p className="truncate text-xs text-slate-500">{designation}</p>
      </div>
      <span className="hidden rounded-full bg-indigo-50 px-2.5 py-1 text-[11px] font-semibold text-indigo-700 sm:inline">
        {roleLabel[user.role] || user.role}
      </span>
    </div>
  );
}

// ---------- notifications ----------
const Field = ({ k, v }) => (
  <div>
    <p className="text-[10px] text-slate-400">{k}</p>
    <p className="text-xs font-medium text-slate-700">{v}</p>
  </div>
);

function NotificationItem({ notification: n, onMarkRead, marking }) {
  const e = n.employee || {}, data = n.data || {};
  const name = data.employeeName || [e.personal?.firstName, e.personal?.middleName, e.personal?.lastName].filter(Boolean).join(" ") || "Employee";
  const lates = data.monthlyLateCount || 0, allowed = data.allowedLates ?? 2, over = Boolean(data.exceededAllowance);
  return (
    <div className={`border-b border-slate-100 p-4 hover:bg-slate-50 ${n.isRead ? "bg-white" : "bg-indigo-50/40"}`}>
      <div className="flex items-start gap-3">
        <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ${over ? "bg-red-100 text-red-600" : "bg-amber-100 text-amber-600"}`}>
          {over ? <AlertTriangle size={18} /> : <Clock size={18} />}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-sm font-semibold text-slate-800">{n.title || "Employee Late Arrival"}</p>
              <p className="mt-0.5 text-xs text-slate-500">{formatDate(n.createdAt)}</p>
            </div>
            {!n.isRead && <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-indigo-600" />}
          </div>
          <p className="mt-2 text-sm leading-5 text-slate-600">{n.message}</p>
          <div className="mt-3 rounded-lg border border-slate-200 bg-white p-3">
            <p className="text-sm font-semibold text-slate-800">{name}</p>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <Field k="Employee ID" v={data.employeeCode || e.employeeId || "-"} />
              <Field k="Department" v={data.department || e.department || "-"} />
              <Field k="Check-in date" v={data.attendanceDate || formatDate(n.createdAt)} />
              <Field k="Check-in time" v={formatTime(data.checkInAt || n.createdAt)} />
            </div>
            <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-3">
              <Field k="Monthly late count" v={`${lates} / ${allowed}`} />
              <span className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${over ? "bg-red-100 text-red-700" : "bg-amber-100 text-amber-700"}`}>
                {over ? "Allowance exceeded" : "Within allowance"}
              </span>
            </div>
          </div>
          {!n.isRead && (
            <button type="button" disabled={marking} onClick={() => onMarkRead(n._id)} className="mt-3 inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-600 hover:text-indigo-800 disabled:opacity-50">
              <Check size={14} />{marking ? "Updating..." : "Mark as read"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

// ---------- layout ----------
export default function Layout() {
  const { user, logout } = useAuth();
  const nav = useNavigate();
  const [open, setOpen] = useState(false);
  const [bellOpen, setBellOpen] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const [unread, setUnread] = useState(0);
  const [nLoading, setNLoading] = useState(false);
  const [nError, setNError] = useState("");
  const [markingId, setMarkingId] = useState(null);
  const isAdmin = user?.role === "admin";

  const fetchNotifications = async (loader = false) => {
    if (!isAdmin) return;
    if (loader) setNLoading(true);
    try {
      const { data } = await api.get("/notifications");
      setNotifications(Array.isArray(data.notifications) ? data.notifications : []);
      setUnread(Number(data.unreadCount || 0));
      setNError("");
    } catch (err) {
      console.error("Failed to load notifications:", err);
      setNError(err.response?.data?.message || "Unable to load notifications.");
    } finally {
      if (loader) setNLoading(false);
    }
  };

  useEffect(() => {
    if (!isAdmin) { setNotifications([]); setUnread(0); return; }
    fetchNotifications(true);
    const id = setInterval(() => fetchNotifications(false), 60000);
    return () => clearInterval(id);
  }, [isAdmin]);

  const handleMarkRead = async id => {
    if (!id || markingId) return;
    setMarkingId(id);
    try {
      await api.patch(`/notifications/${id}/read`);
      setNotifications(p => p.map(i => (i._id === id ? { ...i, isRead: true, readAt: new Date().toISOString() } : i)));
      setUnread(p => Math.max(p - 1, 0));
    } catch (err) {
      console.error("Failed to mark notification as read:", err);
      setNError(err.response?.data?.message || "Unable to update notification.");
    } finally {
      setMarkingId(null);
    }
  };

  if (!user) return null;

  const links = user.role === "admin" ? adminLinks : user.role === "manager" ? managerLinks : empLinks;

  const handleLogout = () => {
    if (window.confirm("Log out of HRMS?")) {
      const manager = user.role === "manager";
      logout();
      nav(manager ? "/manager-login" : "/login", { replace: true });
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 md:flex">
      {open && <div className="fixed inset-0 z-20 bg-slate-900/50 backdrop-blur-sm md:hidden" onClick={() => setOpen(false)} />}

      <aside className={`fixed inset-y-0 left-0 z-30 flex w-60 flex-col bg-slate-900 text-slate-300 shadow-xl transition-transform duration-300 md:sticky md:top-0 md:h-screen md:translate-x-0 ${open ? "translate-x-0" : "-translate-x-full"}`}>
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-5">
          <div className="flex items-center gap-3 text-white">
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-indigo-600 text-lg font-bold">H</span>
            <div>
              <p className="text-lg font-bold tracking-wide">HRMS</p>
              <p className="text-[10px] text-slate-400">Management System</p>
            </div>
          </div>
          <button className="rounded-lg p-2 hover:bg-slate-800 md:hidden" aria-label="Close menu" onClick={() => setOpen(false)}><X size={20} /></button>
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
          {links.map(([to, label, Icon]) => (
            <NavLink key={to} to={to} end onClick={() => setOpen(false)}
              className={({ isActive }) => `group flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition ${isActive ? "bg-indigo-600 text-white" : "text-slate-400 hover:bg-white/10 hover:text-white"}`}>
              <Icon size={18} />
              <span className="flex-1">{label}</span>
            </NavLink>
          ))}
        </nav>

        <div className="border-t border-white/10 p-3">
          <button onClick={handleLogout} className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-slate-400 transition hover:bg-red-500/10 hover:text-red-400">
            <LogOut size={18} /> Logout
          </button>
        </div>
      </aside>

      <div className="min-w-0 flex-1">
        <header className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-slate-200 bg-white/90 px-4 py-3 backdrop-blur md:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <button className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 md:hidden" aria-label="Open menu" onClick={() => setOpen(true)}><Menu size={21} /></button>
            <UserBadge user={user} />
          </div>

          {isAdmin && (
            <div className="relative">
              <button type="button" aria-label="Notifications" title="HR Notifications"
                onClick={() => { const next = !bellOpen; setBellOpen(next); if (next) fetchNotifications(true); }}
                className="relative grid h-10 w-10 place-items-center rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-indigo-600">
                <Bell size={20} />
                {unread > 0 && (
                  <span className="absolute -right-1 -top-1 grid h-5 min-w-5 place-items-center rounded-full border-2 border-white bg-red-500 px-1 text-[10px] font-bold text-white">{unread > 99 ? "99+" : unread}</span>
                )}
              </button>

              {bellOpen && (
                <>
                  <button type="button" aria-label="Close notifications" className="fixed inset-0 z-30 cursor-default" onClick={() => setBellOpen(false)} />
                  <div className="absolute right-0 top-14 z-40 w-[min(420px,calc(100vw-2rem))] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
                    <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
                      <div>
                        <h3 className="text-sm font-bold text-slate-800">HR Notifications</h3>
                        <p className="text-xs text-slate-500">{unread} unread notification{unread !== 1 ? "s" : ""}</p>
                      </div>
                      <div className="flex items-center gap-1">
                        <button type="button" onClick={() => fetchNotifications(true)} disabled={nLoading} title="Refresh notifications" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-indigo-600 disabled:opacity-50">
                          <RefreshCw size={17} className={nLoading ? "animate-spin" : ""} />
                        </button>
                        <button type="button" onClick={() => setBellOpen(false)} title="Close" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"><X size={17} /></button>
                      </div>
                    </div>

                    <div className="max-h-[65vh] overflow-y-auto">
                      {nLoading && notifications.length === 0 ? (
                        <div className="flex flex-col items-center px-4 py-12 text-slate-400"><RefreshCw size={24} className="animate-spin" /><p className="mt-3 text-sm">Loading notifications...</p></div>
                      ) : nError && notifications.length === 0 ? (
                        <div className="px-5 py-10 text-center">
                          <AlertTriangle size={28} className="mx-auto text-red-400" />
                          <p className="mt-3 text-sm font-medium text-slate-700">{nError}</p>
                          <button type="button" onClick={() => fetchNotifications(true)} className="mt-3 text-xs font-semibold text-indigo-600 hover:text-indigo-800">Try again</button>
                        </div>
                      ) : notifications.length === 0 ? (
                        <div className="px-5 py-12 text-center">
                          <CheckCheck size={32} className="mx-auto text-emerald-500" />
                          <p className="mt-3 text-sm font-semibold text-slate-700">All caught up!</p>
                          <p className="mt-1 text-xs text-slate-400">No HR notifications available.</p>
                        </div>
                      ) : notifications.map(n => (
                        <NotificationItem key={n._id} notification={n} onMarkRead={handleMarkRead} marking={markingId === n._id} />
                      ))}
                    </div>

                    {notifications.length > 0 && (
                      <div className="border-t border-slate-100 bg-slate-50 px-4 py-3 text-center text-[11px] text-slate-500">
                        Showing latest {notifications.length} notifications
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          )}
        </header>

        {/* wide enough for the calendar to take one third of the screen */}
        <main className="mx-auto max-w-[1600px] p-4 md:p-6">
          <Outlet />
        </main>
      </div>
    </div>
  );
}