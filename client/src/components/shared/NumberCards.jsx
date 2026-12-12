import { Link } from "react-router-dom";

// Number cards (UI redesign spec, "Number cards"): always one row, equal
// columns, never wraps. Each card shows a label and a value on one line
// each (ellipsis when narrow). Any longer text goes in the detail box,
// which opens under the card on hover and on keyboard focus.
//
// <NumberCards label="Leave summary">
//   <NumberCard label="Pending" value={3} detail="Waiting for approval" icon={Clock} />
// </NumberCards>
//
// detail: only text the page already had; without it the box shows just
// "Label: value" (useful when the label or value is cut off).
// to: makes the card a link. loading: shows a placeholder for the value.

export function NumberCards({ label, className = "", children }) {
  return (
    <div role="list" aria-label={label} className={`number-cards ${className}`}>
      {children}
    </div>
  );
}

export function NumberCard({ label, value, detail, icon: Icon, to, loading = false }) {
  const shown = value ?? 0;

  const body = (
    <>
      <span className="flex min-w-0 items-center gap-1.5 text-label font-medium text-ink-muted">
        {Icon && <Icon size={14} aria-hidden="true" className="shrink-0" />}
        <span className="truncate">{label}</span>
      </span>
      {loading ? (
        <span className="mt-0.5 block h-[26px] w-12 animate-pulse rounded bg-surface-subtle" />
      ) : (
        <span className="block truncate text-stat font-bold text-ink">{shown}</span>
      )}
      <span role="tooltip" className="number-card-tip">
        <span className="block font-semibold">
          {label}: {loading ? "…" : shown}
        </span>
        {detail && <span className="block">{detail}</span>}
      </span>
    </>
  );

  return (
    <div role="listitem" className="number-card-slot">
      {to ? (
        <Link to={to} className="number-card hover:border-control-hover">
          {body}
        </Link>
      ) : (
        <div tabIndex={0} className="number-card">
          {body}
        </div>
      )}
    </div>
  );
}
