// Home dashboard (docs/HOME_DASHBOARD.md): API calls and formatting.
import api from "../../api";
import { withCelebrations } from "./calendarUtils";

// A month's birthdays and work anniversaries (GET /celebrations); [] when
// they can't be loaded, so the calendar still shows the rest.
const monthEnd = (month) => {
  const [y, m] = month.split("-").map(Number);
  return `${month}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, "0")}`;
};
export const monthCelebrations = (month) =>
  api
    .get("/celebrations", { params: { from: `${month}-01`, to: monthEnd(month) } })
    .then((r) => r.data.items || [])
    .catch(() => []);

const withMonthCelebrations = (month) => (calendar) => monthCelebrations(month).then((items) => withCelebrations(calendar, items));

export const homeApi = {
  overview: (date) => api.get("/dashboard/overview", { params: date ? { date } : {} }).then((r) => r.data),
  calendar: (month, company) =>
    api.get("/dashboard/calendar", { params: { month, ...(company ? { company } : {}) } }).then((r) => r.data).then(withMonthCelebrations(month)),
  // Employee version: the signed-in employee's own month.
  me: (month) => api.get("/dashboard/me", { params: { month } }).then((r) => r.data).then(withMonthCelebrations(month)),
};

// Who gets the organisation / team dashboard (same rule as the server).
export const canSeeHome = (user) => {
  const codes = user?.permissions || [];
  return codes.includes("dashboard.read") && codes.some((code) => code === "attendance.org.read" || code === "attendance.team.read");
};

// Who gets the employee version: their own attendance, and no organisation
// or team view.
export const canSeeMyHome = (user) => {
  const codes = user?.permissions || [];
  return !canSeeHome(user) && codes.includes("dashboard.read") && codes.includes("attendance.own.read");
};

// One of the employee's own days (GET /dashboard/me days[]): a short word
// for the calendar and a label for the status card.
export const myDayStatus = (day, today) => {
  if (!day) return { short: "", label: "—" };
  if (day.leave && (day.future || !day.status || day.status === "Leave")) {
    const half = day.leave.dayType === "HalfDay";
    return { short: half ? "½ leave" : "Leave", label: half ? "Half-day leave" : "On leave" };
  }
  if (day.kind === "holiday") return { short: "", label: "Holiday" };
  if (day.kind === "weekly_off") return { short: "", label: "Weekly off" };
  if (day.future) return { short: "", label: "—" };
  const words = { Present: "Present", Late: "Late", "Half Day": "Half day", Absent: "Absent", Leave: "On leave" };
  if (day.status) return { short: day.status === "Half Day" ? "Half" : words[day.status] || day.status, label: words[day.status] || day.status };
  return day.date === today ? { short: "", label: "Not checked in" } : { short: "", label: "No record" };
};

export const clock = (value) =>
  value ? new Date(value).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" }) : "—";

export const hoursText = (minutes) => (minutes ? `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, "0")}m` : "—");

export const todayIST = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

const asDate = (date) => {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12));
};

// "Tuesday, 8 December 2026"
export const longDay = (date) =>
  asDate(date).toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
// "Tue"
export const weekday = (date) => asDate(date).toLocaleDateString("en-IN", { weekday: "short", timeZone: "UTC" });
// "8 Dec"
export const dayMonth = (date) => asDate(date).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });

export const percent = (part, total) => (total ? Math.round((part / total) * 100) : 0);

// A count that may be unknown (future day, weekly off, holiday).
export const shown = (value) => (value === null || value === undefined ? "—" : value);

// Why there are no attendance numbers for the day, or "".
export const noAttendanceReason = (overview) => {
  if (!overview) return "";
  if (overview.day?.future) return "No data yet: this day is in the future.";
  if (overview.day?.kind === "holiday") return `No attendance is recorded: holiday${overview.day.holiday ? ` (${overview.day.holiday})` : ""}.`;
  if (overview.day?.kind === "weekly_off") return "No attendance is recorded: weekly off.";
  return "";
};
