import { useEffect, useId, useState } from "react";
import { ChevronRight, ListTree } from "lucide-react";

import WorkBreakdownTree from "./WorkBreakdownTree";
import { reportSummaryOnce, summaryLabel } from "./workBreakdownUtils";

// Under one line of a saved daily report: an arrow that opens the line's
// work breakdown (and, for a line linked to a task, that task's entries on
// the report date, read-only). docs/WORK_BREAKDOWN.md
export default function DarLineBreakdown({ reportId, lineId }) {
  const [open, setOpen] = useState(false);
  const [summary, setSummary] = useState(null);
  const [reload, setReload] = useState(0);
  const panelId = useId();

  useEffect(() => {
    let alive = true;
    reportSummaryOnce(reportId, reload > 0)
      .then((lines) => alive && setSummary(lines?.[lineId] || null))
      .catch(() => {
        // Counts are extra; the tree shows its own errors.
      });
    return () => {
      alive = false;
    };
  }, [reportId, lineId, reload]);

  const label = summaryLabel(summary);

  return (
    <div className="rounded-lg border border-line bg-surface">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-controls={panelId}
        className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-surface-subtle"
      >
        <ChevronRight size={16} className={`shrink-0 text-ink-muted transition-transform ${open ? "rotate-90" : ""}`} />
        <ListTree size={14} className="shrink-0 text-accent" />
        <span className="text-ui font-semibold text-ink">Work breakdown</span>
        <span className="text-label text-ink-muted">{label || "No breakdowns yet"}</span>
      </button>
      {open && (
        <div id={panelId} className="border-t border-divider px-3 py-2.5">
          <WorkBreakdownTree parent={{ report: reportId, line: lineId }} onChanged={() => setReload((n) => n + 1)} />
        </div>
      )}
    </div>
  );
}
