// Work breakdown (docs/WORK_BREAKDOWN.md): API calls and helpers shared by
// the tree on the Tasks page and on the daily report page.
import api from "../../api";

// A parent is { task } or { report, line }.
const parentParams = (parent) =>
  parent.task ? { task: parent.task } : { report: parent.report, line: parent.line };

export const workEntriesApi = {
  list: (parent) => api.get("/work-entries", { params: parentParams(parent) }).then((r) => r.data),
  taskSummary: (taskIds) =>
    api.get("/work-entries/summary", { params: { tasks: taskIds.join(",") } }).then((r) => r.data?.tasks || {}),
  reportSummary: (reportId) =>
    api.get("/work-entries/summary", { params: { report: reportId } }).then((r) => r.data?.lines || {}),
  removedLines: (reportId) => api.get("/work-entries", { params: { report: reportId, removed: 1 } }).then((r) => r.data),
  create: (parent, fields) => api.post("/work-entries", { ...parentParams(parent), ...fields }).then((r) => r.data),
  update: (id, fields) => api.patch(`/work-entries/${id}`, fields).then((r) => r.data),
  remove: (id, withChildren = false) =>
    api.delete(`/work-entries/${id}`, { params: withChildren ? { withChildren: 1 } : {} }).then((r) => r.data),
  remark: (id, managerRemark) => api.patch(`/work-entries/${id}/manager-remark`, { managerRemark }).then((r) => r.data),
  move: (id, direction) => api.patch(`/work-entries/${id}/move`, { direction }).then((r) => r.data),
};

// Older records have no status: done.
export const isDone = (entry) => entry?.status !== "todo";
export const hasTimes = (entry) => Boolean(entry?.startTime && entry?.endTime);

// The breakdowns still To do on a task (for the "complete the task" question).
export const openPlans = async (taskId) => {
  const data = await workEntriesApi.list({ task: taskId });
  return (data?.entries || []).filter((entry) => !isDone(entry));
};

// Entries in a flat list -> { root: [...], children: Map(id -> [...]) }.
export const buildTree = (entries = []) => {
  const children = new Map();
  const root = [];
  for (const entry of entries) {
    const key = entry.parentEntry ? String(entry.parentEntry) : null;
    if (!key) root.push(entry);
    else {
      if (!children.has(key)) children.set(key, []);
      children.get(key).push(entry);
    }
  }
  return { root, children };
};

// "1h 30m", "45m", "2h"
export const formatMinutes = (minutes) => {
  const total = Math.max(0, Math.round(minutes || 0));
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (h && m) return `${h}h ${m}m`;
  if (h) return `${h}h`;
  return `${m}m`;
};

export const minutesBetween = (start, end) => {
  const toMin = (t) => {
    const [h, m] = String(t || "").split(":").map(Number);
    return Number.isFinite(h) && Number.isFinite(m) ? h * 60 + m : null;
  };
  const a = toMin(start);
  const b = toMin(end);
  return a === null || b === null ? null : b - a;
};

export const formatDay = (date) => {
  if (!date) return "";
  const [y, m, d] = date.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
};

export const formatStamp = (value) =>
  value
    ? new Date(value).toLocaleString("en-IN", {
        day: "numeric",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
        timeZone: "Asia/Kolkata",
      })
    : "";

export const employeeName = (employee) => {
  if (!employee) return "";
  const name = [employee.personal?.firstName, employee.personal?.lastName].filter(Boolean).join(" ");
  return name || employee.user?.name || employee.employeeId || "Unknown";
};

// A daily report line (always done): "3 breakdowns · 2h 30m".
// A task ({ plan: true }): "3 of 5 done · 2h 30m done · 4h planned"
// (parts without time left out).
export const summaryLabel = (summary, { plan = false } = {}) => {
  if (!summary?.allCount) return "";
  const doneMinutes = summary.doneMinutes ?? summary.minutes ?? 0;
  if (plan) {
    const doneCount = summary.doneCount ?? summary.allCount;
    return [
      `${doneCount} of ${summary.allCount} done`,
      doneMinutes ? `${formatMinutes(doneMinutes)} done` : "",
      summary.plannedMinutes ? `${formatMinutes(summary.plannedMinutes)} planned` : "",
    ]
      .filter(Boolean)
      .join(" · ");
  }
  const count = `${summary.allCount} ${summary.allCount === 1 ? "breakdown" : "breakdowns"}`;
  return doneMinutes ? `${count} · ${formatMinutes(doneMinutes)}` : count;
};

// Today in IST, for the date field's default.
export const todayIST = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

// One summary request per report, shared by its lines, kept 30 seconds.
// force: fetch again.
const reportSummaries = new Map();
const SUMMARY_TTL_MS = 30_000;
export const reportSummaryOnce = (reportId, force = false) => {
  const cached = reportSummaries.get(reportId);
  if (force || !cached || Date.now() - cached.at > SUMMARY_TTL_MS) {
    const request = workEntriesApi.reportSummary(reportId).catch((error) => {
      reportSummaries.delete(reportId);
      throw error;
    });
    reportSummaries.set(reportId, { at: Date.now(), request });
  }
  return reportSummaries.get(reportId).request;
};
