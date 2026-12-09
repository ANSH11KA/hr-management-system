// Existing mappings: unchanged, so current pages render exactly as before.
// Each maps to a spec status pair (green approved/present, amber
// pending/late, red rejected/absent, blue on leave, grey off/neutral).
const styles = {
  Present: "badge-ok",
  Late: "badge-warn",
  "Half Day": "badge-warn",
  Absent: "badge-danger",
  Leave: "badge-info",
  Pending: "badge-warn",
  Approved: "badge-ok",
  Rejected: "badge-danger",
  active: "badge-ok",
  probation: "badge-warn",
  inactive: "badge-neutral",
  terminated: "badge-danger",
  Cancelled: "badge-neutral",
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
      <span className={`badge capitalize ${styles[value]}`}>
        {label ?? value}
      </span>
    );
  }

  const resolved = tone || STATUS_TONES[normalise(value)];

  if (!resolved) {
    // Unknown status, no tone: keep the original neutral fallback.
    return (
      <span className="badge badge-neutral capitalize">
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
