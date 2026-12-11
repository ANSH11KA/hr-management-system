import { useEffect, useRef, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import {
  LayoutDashboard, Users, Clock, CalendarDays, User, LogOut, X,
  ClipboardList, Wallet, Bell, CheckCheck,
  AlertTriangle, RefreshCw, Check, Megaphone, Award, Building2,
  KeyRound,
  LockKeyhole,
  ShieldCheck,
} from "lucide-react";

import { useAuth } from "../hooks/useAuth";
import api from "../api";
import { AnnouncementStrip } from "../components/layout/AnnouncementStrip";

// Menu entries: [path, label, required permissions (any one), group].
// Who sees an entry is unchanged from the old flat menu: the user's roles
// pick the lists (HR before Manager before Employee for the same path) and
// the user must hold one of its permissions. The group only decides where
// it shows: as a tab inside a side-menu item, or in the user block ("me").
const adminLinks = [
  ["/", "Dashboard", ["dashboard.read"], "dashboard"],
  ["/employees", "Employees", ["employee.read"], "employees"],
  ["/organization/company", "Company Profile", ["organization.company.manage"], "organisation"],
  ["/organization/business-units", "Business Units", ["organization.business_unit.manage"], "organisation"],
  ["/organization/departments", "Departments", ["organization.department.manage"], "organisation"],
  ["/organization/job-levels", "Job Levels", ["organization.job_level.manage"], "organisation"],
  ["/organization/designations", "Designations", ["organization.designation.manage"], "organisation"],
  ["/organization/locations", "Locations", ["organization.location.manage"], "organisation"],
  ["/organization/transfers", "Employee Transfers", ["organization.transfer.manage"], "employees"],
  ["/tasks", "All Tasks", ["task.read"], "work"],
  ["/attendance", "Attendance", ["attendance.org.read"], "attendance"],
  ["/attendance/report", "Attendance Report", ["attendance.org.read"], "attendance"],
  ["/reports", "Daily Reports", ["dar.review"], "work"],
  ["/leaves", "Leave Requests", ["leave.org.read", "leave.review"], "leave"],
  ["/leave-balances", "Leave Balances", ["leave.org.read"], "leave"],
  ["/leave-report", "Leave Report", ["leave.org.read"], "leave"],
  ["/leave-policy", "Leave Policy", ["leave.policy.manage"], "leave"],
  ["/holidays", "Holidays", ["holiday.manage", "holiday.read"], "attendance"],
  ["/shifts", "Shifts", ["shift.manage"], "attendance"],
  ["/payroll", "Payroll", ["payroll.manage", "payroll.approve", "salary.read", "salary.manage"], "pay"],
  ["/announcements", "Announcements", ["announcement.manage"], "updates"],
  ["/policies", "Company Policies", ["policy.manage"], "updates"],
  ["/performance", "Performance Reviews", ["performance.hr.manage", "performance.review.finalise"], "performance"],
  ["/hr-performance", "Monthly Ratings", ["performance.hr.manage"], "performance"],
  ["/access/roles", "Roles", ["role.read"], "access"],
  ["/access/users", "User Access", ["user.access.manage"], "access"],
  ["/access/audit", "Access Audit", ["role.read"], "access"],
];

const managerLinks = [
  ["/", "Dashboard", ["dashboard.read"], "dashboard"],
  ["/tasks", "Team Tasks", ["task_assignment.read"], "work"],
  ["/attendance", "Team Attendance", ["attendance.team.read"], "attendance"],
  ["/attendance/report", "Team Attendance Report", ["attendance.team.read"], "attendance"],
  ["/reports", "Review Daily Reports", ["dar.team.read", "dar.review"], "work"],
  ["/leaves", "Team Leave Requests", ["leave.team.read", "leave.review"], "leave"],
  ["/leave-balances", "Leave Balances", ["leave.team.read", "leave.own.read"], "leave"],
  ["/leave-report", "Team Leave Report", ["leave.team.read"], "leave"],
  ["/holidays", "Holidays", ["holiday.read"], "attendance"],
  // Added 2026-12-09 (user's decision): managers' own salary and payslips.
  ["/my-payroll", "My Salary", ["payroll.own.read"], "pay"],
  ["/my-payslips", "My Payslips", ["payslip.own.read"], "pay"],
  ["/my-announcements", "Announcements", ["announcement.read"], "updates"],
  ["/company-policies", "Company Policies", ["policy.read"], "updates"],
  ["/performance", "Performance Reviews", ["performance.team.read", "performance.own.read", "performance.review.finalise"], "performance"],
  ["/manager-performance", "Earlier Daily Ratings", ["performance.team.read"], "performance"],
  ["/my-dscs", "My DSCs", ["dsc.own.manage"], "me"],
  ["/profile", "Profile", ["employee.profile.read"], "me"],
];

const empLinks = [
  ["/", "Dashboard", ["dashboard.read"], "dashboard"],
  ["/tasks", "My Tasks", ["task_assignment.read"], "work"],
  ["/attendance", "My Attendance", ["attendance.own.read"], "attendance"],
  ["/reports", "My Reports", ["dar.own.read"], "work"],
  ["/leaves", "My Leaves", ["leave.own.read"], "leave"],
  ["/leave-balances", "My Leave Balance", ["leave.own.read"], "leave"],
  ["/holidays", "Holidays", ["holiday.read"], "attendance"],
  ["/my-payroll", "My Salary", ["payroll.own.read"], "pay"],
  ["/my-payslips", "My Payslips", ["payslip.own.read"], "pay"],
  ["/profile", "Profile", ["employee.profile.read"], "me"],
  ["/my-announcements", "Announcements", ["announcement.read"], "updates"],
  ["/company-policies", "Company Policies", ["policy.read"], "updates"],
  ["/performance", "My Performance", ["performance.own.read", "performance.review.finalise"], "performance"],
  ["/my-performance", "Earlier Ratings", ["performance.own.read"], "performance"],
  ["/my-dscs", "My DSCs", ["dsc.own.manage"], "me"],
];

// Side-menu items, in this order (at most 10). Each shows when the user has
// at least one of its entries; it opens the first one, the rest are tabs.
const GROUPS = [
  ["dashboard", "Dashboard", LayoutDashboard],
  ["employees", "Employees", Users],
  ["organisation", "Organisation", Building2],
  ["attendance", "Attendance", Clock],
  ["leave", "Leave", CalendarDays],
  ["work", "Work", ClipboardList],
  ["performance", "Performance", Award],
  ["pay", "Pay", Wallet],
  ["updates", "Updates", Megaphone],
  ["access", "Access", ShieldCheck],
];

// The entry the current path belongs to: an exact match, else the longest
// entry whose path is a parent of it (/employees/new → Employees).
const entryFor = (links, pathname) => {
  let best = null;
  for (const link of links) {
    const [path] = link;
    const match = pathname === path || (path !== "/" && pathname.startsWith(`${path}/`));
    if (match && (!best || path.length > best[0].length)) best = link;
  }
  return best;
};

const roleLabel = { hr: "HR", manager: "Manager", employee: "Employee" };
const initialsOf = (name) => (name || "User").split(" ").filter(Boolean).map((w) => w[0]).slice(0, 2).join("").toUpperCase();


const formatDate = d => (d ? new Date(d).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) : "-");
const formatTime = d => (d ? new Date(d).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: true }) : "-");

// ---------- the only place the logged-in user's details appear ----------
// Bottom of the side menu: avatar, name and role. It opens Profile, My DSCs
// (for those who have them) and Log out.
function UserBlock({ user, items, onLogout }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const menuId = "user-menu";

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => { if (!ref.current?.contains(e.target)) setOpen(false); };
    const onKey = (e) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDown); document.removeEventListener("keydown", onKey); };
  }, [open]);

  const role = roleLabel[user.role] || user.role;
  const itemClass = "flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-ui font-medium text-ink hover:bg-menu-hover";

  return (
    <div ref={ref} className="relative flex-none border-t border-divider pt-2 max-[720px]:border-t-0 max-[720px]:border-l max-[720px]:pl-2 max-[720px]:pt-0">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        title={`${user.name || "User"} (${role})`}
        onClick={() => setOpen((v) => !v)}
        className="flex w-full flex-col items-center gap-1 rounded-lg px-0.5 py-1 hover:bg-menu-hover max-[720px]:min-w-16"
      >
        <span className="grid h-7 w-7 place-items-center rounded-full bg-avatar-bg text-label font-semibold text-avatar-fg">{initialsOf(user.name)}</span>
        <span className="w-full truncate text-center text-menu font-semibold text-ink">{user.name || "User"}</span>
        <span className="w-full truncate text-center text-menu text-ink-muted">{role}</span>
      </button>

      {open && (
        <div id={menuId} role="menu" aria-label="Your account"
          className="absolute bottom-0 left-full z-50 ml-2 w-48 rounded-lg border border-line bg-surface p-1 shadow-lg max-[720px]:bottom-auto max-[720px]:left-auto max-[720px]:right-0 max-[720px]:top-full max-[720px]:ml-0 max-[720px]:mt-1">
          <p className="truncate px-2.5 pb-1 pt-1.5 text-label text-ink-muted">{user.email}</p>
          {items.map(([to, label]) => (
            <Link key={to} to={to} role="menuitem" onClick={() => setOpen(false)} className={itemClass}>
              {to === "/profile" ? <User size={14} aria-hidden="true" /> : to === "/change-password" ? <LockKeyhole size={14} aria-hidden="true" /> : <KeyRound size={14} aria-hidden="true" />}{label}
            </Link>
          ))}
          <button type="button" role="menuitem" onClick={() => { setOpen(false); onLogout(); }} className={`${itemClass} text-error`}>
            <LogOut size={14} aria-hidden="true" />Logout
          </button>
        </div>
      )}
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

// A notification with a title, message and link: Company Profile expiry
// reminders (COMPANY_EXPIRY), comp-off mismatches (COMP_OFF_MISMATCH) and
// leave events (LEAVE_*) and DSC custody (DSC_*).
function ExpiryNotificationItem({ notification: n, onMarkRead, marking, onOpen }) {
  const data = n.data || {};
  const urgent = typeof data.daysLeft === "number" && data.daysLeft <= 7;
  return (
    <div className={`border-b border-slate-100 p-4 hover:bg-slate-50 ${n.isRead ? "bg-white" : "bg-indigo-50/40"}`}>
      <div className="flex items-start gap-3">
        <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ${urgent ? "bg-red-100 text-red-600" : "bg-amber-100 text-amber-600"}`}>
          <CalendarDays size={18} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-sm font-semibold text-slate-800">{n.title || "Notification"}</p>
              <p className="mt-0.5 text-xs text-slate-500">{formatDate(n.createdAt)}</p>
            </div>
            {!n.isRead && <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-indigo-600" />}
          </div>
          <p className="mt-2 text-sm leading-5 text-slate-600">{n.message}</p>
          <div className="mt-3 flex flex-wrap items-center gap-4">
            {n.link && (
              <button type="button" onClick={() => onOpen(n)} className="text-xs font-semibold text-indigo-600 hover:text-indigo-800">
                {n.type === "COMPANY_EXPIRY" ? "Open in Company Profile" : "Open"}
              </button>
            )}
            {!n.isRead && (
              <button type="button" disabled={marking} onClick={() => onMarkRead(n._id)} className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-indigo-800 disabled:opacity-50">
                <Check size={14} />{marking ? "Updating..." : "Mark as read"}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function NotificationItem({ notification: n, onMarkRead, marking, onOpen }) {
  // Every type except late arrivals: a title, message and link (company
  // expiry, comp-off, leave, DSC, tasks, help requests, DARs, reviews).
  if (n.type !== "LATE_ARRIVAL") {
    return <ExpiryNotificationItem notification={n} onMarkRead={onMarkRead} marking={marking} onOpen={onOpen} />;
  }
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
  const { pathname } = useLocation();
  const [bellOpen, setBellOpen] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const [unread, setUnread] = useState(0);
  const [nLoading, setNLoading] = useState(false);
  const [nError, setNError] = useState("");
  const [markingId, setMarkingId] = useState(null);
  // Everyone signed in has an inbox (leave notifications); HR also sees the
  // shared HR notifications.
  const hasInbox = Boolean(user);

  const [announcements, setAnnouncements] = useState([]);
  const refreshAnnouncements = async () => {
    try {
      const { data } = await api.get("/announcements/employee");
      setAnnouncements(Array.isArray(data.announcements) ? data.announcements : []);
    } catch (err) {
      console.error("Failed to load announcements:", err);
    }
  };
  useEffect(() => {
    if (!user) return;
    refreshAnnouncements();
    const id = setInterval(refreshAnnouncements, 300000);
    return () => clearInterval(id);
  }, [user?.role]);

  const fetchNotifications = async (loader = false) => {
    if (!hasInbox) return;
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
    if (!hasInbox) { setNotifications([]); setUnread(0); return; }
    fetchNotifications(true);
    const id = setInterval(() => fetchNotifications(false), 60000);
    return () => clearInterval(id);
  }, [hasInbox]);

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

const assignedRoles = [
  ...new Set([
    ...(Array.isArray(user.roles) ? user.roles : []),
    user.role,
  ].filter(Boolean)),
];

// HR takes priority over Manager, and Manager over Employee
// when the same route exists in multiple navigation lists.
const roleNavigation = [
  ...(assignedRoles.includes("hr") ? adminLinks : []),
  ...(assignedRoles.includes("manager") ? managerLinks : []),
  ...(assignedRoles.includes("employee") ? empLinks : []),
];

const userPermissions = Array.isArray(user.permissions)
  ? user.permissions
  : [];

const seenPaths = new Set();

const links = roleNavigation.filter(([path, , requiredPermissions]) => {
  if (seenPaths.has(path)) return false;

  const hasPermission = requiredPermissions.some((permission) =>
    userPermissions.includes(permission)
  );

  if (!hasPermission) return false;

  seenPaths.add(path);
  return true;
});

  const handleLogout = () => {
    if (window.confirm("Log out of HRMS?")) {
      // The server says which login page applies (from permissions).
      const loginPath = user.loginPath || "/login";
      logout();
      nav(loginPath, { replace: true });
    }
  };

  // Side-menu items: the groups the user has at least one entry in; Profile
  // and My DSCs live in the user block.
  const menu = GROUPS
    .map(([key, label, Icon]) => ({ key, label, Icon, tabs: links.filter((link) => link[3] === key) }))
    .filter((group) => group.tabs.length > 0);
  // Change password: every signed-in user, so not from the permission-based links.
  const meItems = [...["/profile", "/my-dscs"].map((path) => links.find((link) => link[0] === path && link[3] === "me")).filter(Boolean), ["/change-password", "Change password"]];
  const current = entryFor(links, pathname);
  const activeGroup = current ? menu.find((group) => group.key === current[3]) : null;
  const tabs = activeGroup?.tabs.length > 1 ? activeGroup.tabs : [];
  const announcementsPage = links.find(([path]) => path === "/my-announcements" || path === "/announcements")?.[0];

  // Exact match when another entry sits under this one (/attendance and
  // /attendance/report), as in the old menu.
  const exact = (to) => to === "/" || links.some(([other]) => other.startsWith(`${to}/`));

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-ground max-[720px]:h-auto max-[720px]:overflow-visible">
      <AnnouncementStrip items={announcements} to={announcementsPage} />

      {/* Side menu and content column. Must not wrap on desktop, or the
          content stops scrolling (UI redesign spec, layout traps). */}
      <div className="flex min-h-0 flex-1 max-[720px]:flex-col">
        <aside className="flex w-[84px] flex-none flex-col gap-0.5 border-r border-line bg-surface px-1.5 py-2 max-[720px]:w-full max-[720px]:flex-row max-[720px]:items-center max-[720px]:gap-1 max-[720px]:overflow-x-auto max-[720px]:border-b max-[720px]:border-r-0">
          <Link to="/" aria-label="HRMS home" title="HRMS"
            className="mx-auto mb-1.5 grid h-9 w-9 flex-none place-items-center rounded-lg bg-accent text-ui font-bold text-white max-[720px]:mx-1 max-[720px]:mb-0">
            H
          </Link>

          <nav aria-label="Main menu" className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden max-[720px]:flex-row max-[720px]:overflow-visible">
            {menu.map(({ key, label, Icon, tabs: groupTabs }) => {
              const active = activeGroup?.key === key;
              return (
                <Link key={key} to={groupTabs[0][0]} aria-current={active ? "page" : undefined}
                  className={`flex flex-none flex-col items-center gap-0.5 rounded-lg px-0 py-1 text-center text-menu font-semibold tracking-[-0.02em] transition-colors max-[720px]:min-w-16 ${
                    active ? "bg-accent-soft text-accent" : "text-ink-menu hover:bg-menu-hover"
                  }`}>
                  <Icon size={20} strokeWidth={1.8} aria-hidden="true" />
                  <span className="w-full truncate">{label}</span>
                </Link>
              );
            })}
          </nav>

          <UserBlock user={user} items={meItems} onLogout={handleLogout} />
        </aside>

        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden max-[720px]:overflow-visible">
          <header className="flex flex-none flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-line bg-surface px-4 py-2">
            <div className="min-w-0">
              <p className="truncate text-page-title font-bold text-ink">{activeGroup?.label || current?.[1] || "HRMS"}</p>
              {activeGroup && current && <p className="truncate text-label text-ink-muted">{current[1]}</p>}
            </div>
            <div className="flex shrink-0 items-center gap-2">
          {hasInbox && (
            <div className="relative">
              <button type="button" aria-label="Notifications" title="HR Notifications"
                onClick={() => { const next = !bellOpen; setBellOpen(next); if (next) fetchNotifications(true); }}
                className="relative grid h-8 w-8 place-items-center rounded-md border border-control bg-surface text-ink-menu hover:border-control-hover hover:text-accent">
                <Bell size={20} />
                {unread > 0 && (
                  <span className="absolute -right-1 -top-1 grid h-5 min-w-5 place-items-center rounded-full border-2 border-white bg-red-500 px-1 text-[10px] font-bold text-white">{unread > 99 ? "99+" : unread}</span>
                )}
              </button>

              {bellOpen && (
                <>
                  <button type="button" aria-label="Close notifications" className="fixed inset-0 z-30 cursor-default" onClick={() => setBellOpen(false)} />
                  <div className="absolute right-0 top-full z-40 mt-2 w-[min(420px,calc(100vw-2rem))] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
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
                        <NotificationItem
                          key={n._id}
                          notification={n}
                          onMarkRead={handleMarkRead}
                          marking={markingId === n._id}
                          onOpen={(item) => {
                            setBellOpen(false);
                            if (!item.isRead) handleMarkRead(item._id);
                            if (item.link?.startsWith("/")) nav(item.link);
                          }}
                        />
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
            </div>
          </header>

          {tabs.length > 0 && (
            <nav aria-label={`${activeGroup.label} pages`}
              className="flex flex-none gap-4 overflow-x-auto border-b border-line bg-surface px-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {tabs.map(([to, label]) => (
                <NavLink key={to} to={to} end={exact(to)}
                  className={({ isActive }) => `-mb-px inline-flex h-[38px] flex-none items-center whitespace-nowrap border-b-2 text-ui font-semibold transition-colors ${
                    isActive ? "border-accent text-accent" : "border-transparent text-ink-menu hover:text-ink"
                  }`}>
                  {label}
                </NavLink>
              ))}
            </nav>
          )}

          <main data-app-main className="min-h-0 flex-1 overflow-y-auto px-4 pb-5 pt-3 max-[720px]:overflow-visible">
            <Outlet context={{ announcements, refreshAnnouncements }} />
          </main>
        </div>
      </div>
    </div>
  );
}
