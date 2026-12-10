// Home dashboard calendar: tags, month arithmetic and the items of a day.
// Kept apart from the components (React fast refresh).

export const TAGS = {
  holiday: { letter: "H", label: "Holiday", className: "bg-tag-holiday-bg text-tag-holiday-fg" },
  announcement: { letter: "A", label: "Announcement", className: "bg-tag-announcement-bg text-tag-announcement-fg" },
  task: { letter: "T", label: "Important task", className: "bg-tag-task-bg text-tag-task-fg" },
  meeting: { letter: "M", label: "Meeting", className: "bg-tag-meeting-bg text-tag-meeting-fg" },
};

const pad = (n) => String(n).padStart(2, "0");

export const shiftMonth = (month, by) => {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + by, 1));
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`;
};

// { "YYYY-MM-DD": { holiday: n, announcement: n, task: n } }
export const kindsByDay = (calendar) => {
  const out = {};
  const add = (kind, items = []) =>
    items.forEach((item) => {
      if (!item.date) return;
      out[item.date] = out[item.date] || {};
      out[item.date][kind] = (out[item.date][kind] || 0) + 1;
    });
  add("holiday", calendar?.holidays);
  add("announcement", calendar?.announcements);
  add("task", calendar?.tasks);
  return out;
};

const time = (value) =>
  value ? new Date(value).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" }) : "";

export const dayItems = (calendar, date) => [
  ...(calendar?.holidays || []).filter((h) => h.date === date).map((h) => ({ kind: "holiday", id: h._id, title: h.title, note: h.type ? `${h.type} holiday` : "Holiday" })),
  ...(calendar?.announcements || [])
    .filter((a) => a.date === date)
    .map((a) => ({
      kind: "announcement",
      id: a._id,
      title: a.title,
      important: a.important,
      note: `${a.scheduled ? "Scheduled for" : "Published"} ${time(a.time)}`.trim(),
    })),
  ...(calendar?.tasks || [])
    .filter((t) => t.date === date)
    .map((t) => ({ kind: "task", id: t._id, title: t.title, note: `${t.priority} · due this day${t.assignee ? ` · ${t.assignee}` : ""}` })),
];
