import { useState } from "react";
import { ListChecks, Pencil, MessageSquare, Plus } from "lucide-react";

import BreakdownStepRow from "./BreakdownStepRow";

// The expandable list of steps shown under a task card.
export default function BreakdownAccordion({
  steps,
  isEmployee,
  taskLocked,
  onOpenBreakdown,
}) {
  const [openSteps, setOpenSteps] = useState({});

  const toggleStep = (id) =>
    setOpenSteps((prev) => ({ ...prev, [id]: !prev[id] }));

  const canPlan = isEmployee && !taskLocked;

  if (steps.length === 0) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dashed border-slate-300 bg-white px-3 py-2.5">
        <p className="flex items-center gap-2 text-xs text-slate-500">
          <ListChecks size={15} className="text-slate-400" />
          {canPlan
            ? "No breakdown yet. Split this task into scheduled steps."
            : "No breakdown yet. The employee has not planned this task."}
        </p>

        {canPlan && (
          <button
            onClick={onOpenBreakdown}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
          >
            <Plus size={13} />
            Add breakdown
          </button>
        )}
      </div>
    );
  }

  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-xs font-semibold text-slate-600">
          <ListChecks size={14} className="text-blue-600" />
          Breakdown · {steps.length} {steps.length === 1 ? "step" : "steps"}
        </p>

        <button
          onClick={onOpenBreakdown}
          className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-white px-2.5 py-1 text-xs font-semibold text-blue-700 hover:bg-blue-50"
        >
          {isEmployee ? <Pencil size={12} /> : <MessageSquare size={12} />}
          {isEmployee
            ? taskLocked
              ? "Open full view"
              : "Edit breakdown"
            : "Review & add remark"}
        </button>
      </div>

      <ol className="space-y-1.5">
        {steps.map((step, index) => {
          const id = step._id || index;

          return (
            <BreakdownStepRow
              key={id}
              step={step}
              index={index}
              open={Boolean(openSteps[id])}
              onToggle={() => toggleStep(id)}
            />
          );
        })}
      </ol>
    </div>
  );
}
