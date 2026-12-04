import { useMemo, useState } from "react";
import { ChevronDown, Users } from "lucide-react";

import HelpRequestRow from "./HelpRequestRow";

// Collapsible list of help requests. Hidden when there are none.
export default function HelpRequestsPanel({
  requests,
  submitting,
  onHelperRespond,
  onManagerRespond,
  onCancel,
}) {
  const [manualOpen, setManualOpen] = useState(null);

  const sorted = useMemo(() => {
    const needsAction = (r) => (r.canHelperRespond || r.canManagerRespond ? 1 : 0);

    return [...requests].sort(
      (a, b) =>
        needsAction(b) - needsAction(a) ||
        new Date(b.createdAt) - new Date(a.createdAt)
    );
  }, [requests]);

  const actionCount = requests.filter(
    (r) => r.canHelperRespond || r.canManagerRespond
  ).length;

  if (requests.length === 0) return null;

  // Open by default only when something needs the viewer's action.
  const open = manualOpen ?? actionCount > 0;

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
          <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">
            {requests.length}
          </span>
          {actionCount > 0 && (
            <span className="rounded-md bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-700">
              {actionCount} need your action
            </span>
          )}
        </span>

        <ChevronDown
          size={16}
          className={`text-slate-400 transition-transform ${
            open ? "rotate-180" : ""
          }`}
        />
      </button>

      {open && (
        <ul className="space-y-2 border-t border-slate-100 bg-slate-50/60 p-2.5">
          {sorted.map((request) => (
            <HelpRequestRow
              key={request._id}
              request={request}
              submitting={submitting}
              onHelperRespond={onHelperRespond}
              onManagerRespond={onManagerRespond}
              onCancel={onCancel}
            />
          ))}
        </ul>
      )}
    </div>
  );
}
