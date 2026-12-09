// Home dashboard (docs/HOME_DASHBOARD.md): API calls and formatting.
import api from "../../api";

export const homeApi = {
  overview: (date) => api.get("/dashboard/overview", { params: date ? { date } : {} }).then((r) => r.data),
  calendar: (month, company) =>
    api.get("/dashboard/calendar", { params: { month, ...(company ? { company } : {}) } }).then((r) => r.data),
};

// Who gets the organisation / team dashboard (same rule as the server).
export const canSeeHome = (user) => {
  const codes = user?.permissions || [];
  return codes.includes("dashboard.read") && codes.some((code) => code === "attendance.org.read" || code === "attendance.team.read");
};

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
