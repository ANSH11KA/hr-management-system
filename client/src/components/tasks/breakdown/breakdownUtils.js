export const STEP_STATUSES = ["Incomplete", "In Progress", "Completed", "On Hold"];

export const stepStatusStyles = {
  Incomplete: "bg-rose-100 text-rose-700",
  "In Progress": "bg-blue-100 text-blue-700",
  Completed: "bg-emerald-100 text-emerald-700",
  "On Hold": "bg-amber-100 text-amber-700",
};

export const inputClass =
  "w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-500";

export const labelClass = "mb-1.5 block text-xs font-semibold text-slate-600";

// Local (not UTC) YYYY-MM-DD, so dates are correct in India early mornings.
export const toLocalISO = (d = new Date()) => {
  const offset = d.getTimezoneOffset();
  return new Date(d.getTime() - offset * 60000).toISOString().slice(0, 10);
};

export const formatDate = (date) => {
  if (!date) return "No date";
  return new Date(`${String(date).slice(0, 10)}T00:00:00`).toLocaleDateString(
    "en-IN",
    { day: "2-digit", month: "short", year: "numeric" }
  );
};

export const formatTime = (time) => {
  if (!time) return "--:--";
  const [h, m] = time.split(":").map(Number);
  const suffix = h >= 12 ? "PM" : "AM";
  const hour = h % 12 || 12;
  return `${hour}:${String(m).padStart(2, "0")} ${suffix}`;
};

export const minutesBetween = (start, end) => {
  if (!start || !end) return null;
  const [sh, sm] = start.split(":").map(Number);
  const [eh, em] = end.split(":").map(Number);
  return eh * 60 + em - (sh * 60 + sm);
};

export const formatDuration = (mins) => {
  if (mins === null || mins <= 0) return "";
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h && m) return `${h}h ${m}m`;
  if (h) return `${h}h`;
  return `${m}m`;
};

// API shape -> flat form state
export const normalizeStep = (step, fallbackKey) => ({
  key: step._id || fallbackKey,
  _id: step._id,
  title: step.title || "",
  description: step.description || "",
  date: step.date ? String(step.date).slice(0, 10) : "",
  startTime: step.startTime || "",
  endTime: step.endTime || "",
  status: step.status || "Incomplete",
  hasBlocker: Boolean(step.blocker?.hasBlocker),
  blockerDescription: step.blocker?.description || "",
  resolutionPlan: step.blocker?.resolutionPlan || "",
  blockerStatus: step.blocker?.status || "Open",
  resolutionNote: step.blocker?.resolutionNote || "",
  employeeRemark: step.employeeRemark || "",
  managerRemark: step.managerRemark || "",
  managerRemarkAt: step.managerRemarkAt || null,
});

// flat form state -> API shape (manager remark is never sent from here)
export const serializeStep = (step, index) => ({
  ...(step._id ? { _id: step._id } : {}),
  order: index + 1,
  title: step.title.trim(),
  description: step.description.trim(),
  date: step.date,
  startTime: step.startTime,
  endTime: step.endTime,
  status: step.status,
  blocker: step.hasBlocker
    ? {
        hasBlocker: true,
        description: step.blockerDescription.trim(),
        resolutionPlan: step.resolutionPlan.trim(),
        status: step.blockerStatus,
        resolutionNote: step.resolutionNote.trim(),
      }
    : { hasBlocker: false },
  employeeRemark: step.employeeRemark.trim(),
});

// Returns the first validation message, or "" when everything is valid.
export const validateSteps = (steps) => {
  for (let i = 0; i < steps.length; i += 1) {
    const s = steps[i];
    const n = i + 1;

    if (!s.title.trim()) return `Step ${n}: please enter a title.`;
    if (!s.date) return `Step ${n}: please select a date.`;
    if (!s.startTime || !s.endTime)
      return `Step ${n}: please set a start and end time.`;
    if (minutesBetween(s.startTime, s.endTime) <= 0)
      return `Step ${n}: end time must be after start time.`;

    if (s.hasBlocker) {
      if (!s.blockerDescription.trim())
        return `Step ${n}: describe what is blocking you.`;
      if (s.blockerStatus === "Open" && !s.resolutionPlan.trim())
        return `Step ${n}: explain how you plan to resolve the blocker.`;
      if (s.blockerStatus === "Resolved" && !s.resolutionNote.trim())
        return `Step ${n}: explain how the blocker was resolved.`;
    }

    if (s.status === "Completed" && s.hasBlocker && s.blockerStatus === "Open")
      return `Step ${n}: resolve the blocker before marking this step completed.`;
  }

  return "";
};
