import { useEffect, useId, useRef } from "react";
import { X } from "lucide-react";

// The app's own dialog (no browser popups): a title, a body and a footer,
// closed by its X, Escape or the backdrop. Focus moves into it on open and
// back to where it was on close.
export default function Dialog({ title, description, onClose, children, footer, busy = false, size = "max-w-lg" }) {
  const box = useRef(null);
  const titleId = useId();

  useEffect(() => {
    const before = document.activeElement;
    const first = box.current?.querySelector("input, select, textarea, button:not([data-close])");
    (first || box.current)?.focus();
    const onKey = (event) => {
      if (event.key === "Escape" && !busy) onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      before?.focus?.();
    };
  }, [onClose, busy]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center overflow-y-auto bg-slate-950/50 p-0 sm:items-center sm:p-4"
      onMouseDown={(event) => event.target === event.currentTarget && !busy && onClose()}
    >
      <div
        ref={box}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={`flex max-h-[100dvh] w-full ${size} flex-col rounded-t-lg bg-surface shadow-2xl outline-none sm:max-h-[90vh] sm:rounded-lg`}
      >
        <header className="flex items-start justify-between gap-3 border-b border-divider px-4 py-3">
          <div className="min-w-0">
            <h2 id={titleId} className="text-panel-title font-semibold text-ink">
              {title}
            </h2>
            {description && <p className="text-label text-ink-muted">{description}</p>}
          </div>
          <button type="button" data-close onClick={onClose} disabled={busy} className="rounded p-1 text-ink-muted hover:bg-surface-subtle" aria-label="Close">
            <X size={18} aria-hidden="true" />
          </button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">{children}</div>
        {footer && <footer className="flex flex-col-reverse gap-2 border-t border-divider px-4 py-3 sm:flex-row sm:justify-end">{footer}</footer>}
      </div>
    </div>
  );
}
