import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { tones } from "./utils";
import { Sparkline } from "./SparkLine";

// Number card (UI redesign spec): label, value and 7-day graph on the card.
// The explanation, the 7-day figures and the link hint open in the detail
// box under the card on hover and on keyboard focus. Sits in a
// "number-cards" row (one row, never wraps); the whole card is a link.
export function StatCard({ label, value, icon: Icon, tone = "indigo", to, trend, description }) {
  const t = tones[tone] || tones.indigo;
  const pts = Array.isArray(trend) ? trend.map(Number).filter(Number.isFinite) : [];
  const avg = pts.length ? pts.reduce((a, b) => a + b, 0) / pts.length : null;
  const shown = value ?? 0;

  return (
    <div className="number-card-slot">
      <Link to={to} className="number-card hover:border-control-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/40">
        <span className="flex min-w-0 items-center gap-1.5">
          <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded ${t.icon}`}><Icon size={12} aria-hidden="true" /></span>
          <span className="truncate text-label font-medium text-ink-muted">{label}</span>
        </span>
        <span className="block truncate text-stat font-bold text-ink">{shown}</span>
        <Sparkline data={trend} color={t.line} />

        <span role="tooltip" className="number-card-tip">
          <span className="block font-semibold">{label}: {shown}</span>
          {description && <span className="block">{description}</span>}
          {avg !== null && (
            <span className="block">7-day avg {avg.toFixed(1)} · high {Math.max(...pts)} · low {Math.min(...pts)}</span>
          )}
          <span className="mt-0.5 inline-flex items-center gap-1 font-semibold">View details <ArrowRight size={12} aria-hidden="true" /></span>
        </span>
      </Link>
    </div>
  );
}
