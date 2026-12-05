// Existing mappings: unchanged, so current pages render exactly as before.
const styles = {
  Present: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  Late: "bg-amber-50 text-amber-700 ring-amber-200",
  "Half Day": "bg-orange-50 text-orange-700 ring-orange-200",
  Absent: "bg-red-50 text-red-700 ring-red-200",
  Leave: "bg-sky-50 text-sky-700 ring-sky-200",
  Pending: "bg-amber-50 text-amber-700 ring-amber-200",
  Approved: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  Rejected: "bg-red-50 text-red-700 ring-red-200",
  active: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  probation: "bg-amber-50 text-amber-700 ring-amber-200",
  inactive: "bg-slate-100 text-slate-600 ring-slate-200",
  terminated: "bg-red-50 text-red-700 ring-red-200",
  Cancelled: "bg-slate-100 text-slate-600 ring-slate-200",
};

// Tone badges (Company Profile spec §2): "badge badge-<tone>" in index.css.
const TONE_CLASSES = {
  ok: "badge-ok",
  warn: "badge-warn",
  info: "badge-info",
  neutral: "badge-neutral",
  danger: "badge-danger",
};

// Status codes used by Company Profile. Keys are normalised (lower case,
// underscores), so "Pending verification" and "pending_verification" match.
const STATUS_TONES = {
  complete: "ok",
  verified: "ok",
  needs_attention: "warn",
  pending: "warn",
  pending_approval: "warn",
  pending_verification: "warn",
  needs_update: "warn",
  expiring: "warn",
  suspended: "warn",
  under_closure: "warn",
  applied: "info",
  not_started: "neutral",
  not_applicable: "neutral",
  cancelled: "neutral",
  inactive: "neutral",
  rejected: "danger",
  expired: "danger",
  struck_off: "danger",
};

const normalise = (value) =>
  String(value ?? "").trim().toLowerCase().replace(/[\s-]+/g, "_");

const humanise = (value) => {
  const text = String(value ?? "").replace(/_/g, " ");
  return text.charAt(0).toUpperCase() + text.slice(1);
};

// <StatusBadge value="Approved" />                       existing pages
// <StatusBadge value="pending_approval" />               tone from STATUS_TONES
// <StatusBadge value="llp" label="LLP" tone="info" />    explicit tone + label
export default function StatusBadge({ value, label, tone }) {
  if (!tone && styles[value]) {
    return (
      <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-medium capitalize ring-1 ring-inset ${styles[value]}`}>
        {label ?? value}
      </span>
    );
  }

  const resolved = tone || STATUS_TONES[normalise(value)];

  if (!resolved) {
    // Unknown status, no tone: keep the original neutral fallback.
    return (
      <span className="inline-block rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium capitalize text-slate-600 ring-1 ring-inset ring-slate-200">
        {label ?? value}
      </span>
    );
  }

  return (
    <span className={`badge ${TONE_CLASSES[resolved] || TONE_CLASSES.neutral}`}>
      {label ?? humanise(value)}
    </span>
  );
}
