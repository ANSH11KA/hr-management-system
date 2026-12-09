import { AlertCircle, RefreshCw } from "lucide-react";

// A card of the Home dashboard with its own loading, empty and error
// states, so one failed card never blanks the page.
export default function HomeCard({ title, subtitle, right, loading, error, onRetry, empty, emptyText, className = "", children }) {
  let body = children;
  if (error) {
    body = (
      <div role="alert" className="flex flex-col items-start gap-2 text-label text-error">
        <span className="flex items-center gap-1.5 font-medium">
          <AlertCircle size={14} aria-hidden="true" /> {error}
        </span>
        {onRetry && (
          <button type="button" onClick={onRetry} className="btn-secondary btn-sm">
            <RefreshCw size={14} aria-hidden="true" /> Try again
          </button>
        )}
      </div>
    );
  } else if (loading) {
    body = (
      <div aria-busy="true" aria-label={`${title}: loading`} className="space-y-2">
        <div className="h-4 w-2/3 animate-pulse rounded bg-surface-subtle" />
        <div className="h-24 animate-pulse rounded bg-surface-subtle" />
      </div>
    );
  } else if (empty) {
    body = <p className="text-label text-ink-muted">{emptyText}</p>;
  }

  return (
    <section className={`card flex min-w-0 flex-col ${className}`} aria-label={title}>
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-divider px-3 py-2.5">
        <div className="min-w-0">
          <h2 className="text-ui font-semibold text-ink">{title}</h2>
          {subtitle && <p className="text-label text-ink-muted">{subtitle}</p>}
        </div>
        {right}
      </header>
      <div className="min-w-0 flex-1 p-3">{body}</div>
    </section>
  );
}
