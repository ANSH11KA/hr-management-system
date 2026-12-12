import { useEffect, useMemo, useState } from "react";
import { History } from "lucide-react";

import WorkEntryRow from "./WorkEntryRow";
import { buildTree, summaryLabel, workEntriesApi } from "./workBreakdownUtils";

// Breakdown entries of lines that were removed from a report, read-only,
// so nothing typed disappears (docs/WORK_BREAKDOWN.md). Shows nothing when
// there are none.
export default function DarRemovedLineEntries({ reportId }) {
  const [data, setData] = useState(null);

  useEffect(() => {
    let alive = true;
    workEntriesApi
      .removedLines(reportId)
      .then((result) => alive && setData(result))
      .catch(() => {
        // Optional block: nothing to show on error.
      });
    return () => {
      alive = false;
    };
  }, [reportId]);

  const tree = useMemo(() => buildTree(data?.entries), [data]);
  if (!data?.entries?.length) return null;

  const ctx = { tree, summary: data.summary, canAdd: false, canRemark: false, readOnly: true, people: [], helpRequests: [] };
  return (
    <div className="space-y-1">
      <p className="flex items-center gap-1.5 text-label font-semibold text-ink-label">
        <History size={14} className="text-ink-muted" />
        From a removed line · {summaryLabel(data.summary.root)} (read-only)
      </p>
      <ul className="rounded-md border border-line bg-surface">
        {tree.root.map((entry) => (
          <WorkEntryRow key={entry._id} entry={entry} ctx={ctx} />
        ))}
      </ul>
    </div>
  );
}
