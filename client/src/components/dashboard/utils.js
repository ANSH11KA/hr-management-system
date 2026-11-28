export const MAX_LUNCH_MINUTES = 60;

export const tones = {
  indigo: { icon: "bg-indigo-50 text-indigo-600", line: "#6366f1" },
  green: { icon: "bg-emerald-50 text-emerald-600", line: "#10b981" },
  red: { icon: "bg-rose-50 text-rose-600", line: "#f43f5e" },
  amber: { icon: "bg-amber-50 text-amber-600", line: "#f59e0b" },
  sky: { icon: "bg-sky-50 text-sky-600", line: "#0ea5e9" },
  violet: { icon: "bg-violet-50 text-violet-600", line: "#8b5cf6" },
};

export const fmtDate = v => {
  if (!v) return "-";
  const d = new Date(`${String(v).slice(0, 10)}T00:00:00`);
  return Number.isNaN(d.getTime())
    ? String(v)
    : d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
};
export const fmtTime = v => {
  const d = v ? new Date(v) : null;
  return !d || Number.isNaN(d.getTime())
    ? "-"
    : d.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" });
};
export const fmtDuration = m => {
  if (m == null || !Number.isFinite(Number(m))) return "-";
  const t = Math.max(0, Math.floor(Number(m)));
  return `${Math.floor(t / 60)}h ${t % 60}m`;
};
export const dayKey = v => String(v || "").slice(0, 10);
export const pad = n => String(n).padStart(2, "0");

export const priorityOrder = { Urgent: 1, High: 2, Normal: 3 };
export const priorityStyle = p =>
  p === "Urgent"
    ? { badge: "bg-rose-100 text-rose-700 border-rose-200", border: "border-l-rose-500", icon: "bg-rose-100 text-rose-600" }
    : p === "High"
      ? { badge: "bg-amber-100 text-amber-700 border-amber-200", border: "border-l-amber-500", icon: "bg-amber-100 text-amber-600" }
      : { badge: "bg-indigo-100 text-indigo-700 border-indigo-200", border: "border-l-indigo-500", icon: "bg-indigo-100 text-indigo-600" };

export const liveLunch = (a, now = Date.now()) => {
  if (!a?.lunchOutAt) return null;
  let m = Number(a.lunchMinutes || 0);
  if (!a.lunchInAt) m += Math.max(0, Math.floor((now - new Date(a.lunchOutAt).getTime()) / 60000));
  return Math.max(0, m);
};
export const liveWorking = (a, now = Date.now()) => {
  if (!a?.checkInAt) return null;
  if (a.checkOutAt) {
    if (a.workingMinutes != null) return Number(a.workingMinutes);
    if (a.totalMinutes != null) return Math.max(0, Number(a.totalMinutes) - Number(a.lunchMinutes || 0));
    return null;
  }
  const elapsed = Math.max(0, Math.floor((now - new Date(a.checkInAt).getTime()) / 60000));
  return Math.max(0, elapsed - (liveLunch(a, now) || 0));
};