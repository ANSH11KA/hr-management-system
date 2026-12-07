import { useEffect, useMemo, useState } from "react";
import { ChevronDown, Users } from "lucide-react";

import HelpRequestRow from "./HelpRequestRow";
import { ENDED_STATUSES, needsAction } from "./helpUtils";

const VIEWS = [
  { key: "open", label: "Open" },
  { key: "all", label: "All" },
];

// Collapsible list of help requests. Hidden when there are none.
// highlightId (?help=<id> from a notification) opens the panel on that request.
export default function HelpRequestsPanel({ requests, submitting, highlightId, onHelperRespond, onManagerRespond, onProgress, onCancel, onRevoke }) {
  const [manualOpen, setManualOpen] = useState(null);
  const [view, setView] = useState("open");

  const sorted = useMemo(() => {
    const shown = view === "open" ? requests.filter((r) => r._id === highlightId || (!ENDED_STATUSES.includes(r.status) && r.status !== "Completed")) : requests;
    return [...shown].sort((a, b) => Number(needsAction(b)) - Number(needsAction(a)) || new Date(b.createdAt) - new Date(a.createdAt));
  }, [requests, view, highlightId]);

  const actionCount = requests.filter(needsAction).length;
  const highlightFound = Boolean(highlightId) && requests.some((r) => r._id === highlightId);

  useEffect(() => {
    if (highlightFound) document.getElementById(`help-${highlightId}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [highlightFound, highlightId]);

  if (requests.length === 0) return null;

  // Open by default only when something needs the viewer's action.
  const open = manualOpen ?? (actionCount > 0 || highlightFound);

  return (
    <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
      <button
        onClick={() => setManualOpen(!open)}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-2 px-4 py-2.5 text-left hover:bg-slate-50"
      >
        <span className="flex items-center gap-2 text-sm font-bold text-slate-800">
          <Users size={16} className="text-blue-600" />
          Help Requests
          <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">{requests.length}</span>
          {actionCount > 0 && <span className="rounded-md bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-700">{actionCount} need your action</span>}
        </span>
        <ChevronDown size={16} className={`text-slate-400 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>

      {open && (
        <div className="border-t border-slate-100 bg-slate-50/60 p-2.5">
          <div className="mb-2 flex gap-1">
            {VIEWS.map((v) => (
              <button
                key={v.key}
                onClick={() => setView(v.key)}
                className={`rounded-md px-2.5 py-1 text-xs font-semibold ${view === v.key ? "bg-blue-600 text-white" : "bg-white text-slate-600 hover:bg-slate-100"}`}
              >
                {v.label}
              </button>
            ))}
          </div>
          {sorted.length === 0 ? (
            <p className="px-2 py-3 text-xs text-slate-500">No open help requests.</p>
          ) : (
            <ul className="space-y-2">
              {sorted.map((request) => (
                <HelpRequestRow
                  key={request._id}
                  request={request}
                  submitting={submitting}
                  highlighted={request._id === highlightId}
                  onHelperRespond={onHelperRespond}
                  onManagerRespond={onManagerRespond}
                  onProgress={onProgress}
                  onCancel={onCancel}
                  onRevoke={onRevoke}
                />
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
