import { useState } from "react";
import { ListChecks, Pencil, MessageSquare, Plus, Eye } from "lucide-react";

import BreakdownStepRow from "./BreakdownStepRow";

// The expandable list of steps shown under a task card (the arrow).
//   isEmployee: the user works on the task (assignee or helper)
//   canPlan:    may add and change steps (also their manager and HR)
//   canRemark:  may leave a manager remark (a reviewer, not on own task)
export default function BreakdownAccordion({
  steps,
  isEmployee,
  canPlan,
  canRemark,
  taskLocked,
  onOpenBreakdown,
}) {
  const [openSteps, setOpenSteps] = useState({});

  const toggleStep = (id) =>
    setOpenSteps((prev) => ({ ...prev, [id]: !prev[id] }));

  const plan = canPlan && !taskLocked;

  if (steps.length === 0) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dashed border-slate-300 bg-white px-3 py-2.5">
        <p className="flex items-center gap-2 text-xs text-slate-500">
          <ListChecks size={15} className="text-slate-400" />
          {plan
            ? "No breakdown yet. Split this task into scheduled steps."
            : taskLocked
            ? "No breakdown was planned for this task."
            : "No breakdown yet. The employee has not planned this task."}
        </p>

        {plan && (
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

  const action = plan
    ? { icon: <Pencil size={12} />, label: canRemark ? "Edit steps & remarks" : "Edit breakdown" }
    : canRemark
    ? { icon: <MessageSquare size={12} />, label: "Review & add remark" }
    : { icon: <Eye size={12} />, label: "Open full view" };

  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-xs font-semibold text-slate-600">
          <ListChecks size={14} className="text-blue-600" />
          Breakdown · {steps.length} {steps.length === 1 ? "step" : "steps"}
        </p>

        <div className="flex flex-wrap gap-2">
          {plan && (
            <button
              onClick={onOpenBreakdown}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-blue-700"
            >
              <Plus size={12} />
              Add step
            </button>
          )}
          <button
            onClick={onOpenBreakdown}
            className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-white px-2.5 py-1 text-xs font-semibold text-blue-700 hover:bg-blue-50"
          >
            {action.icon}
            {action.label}
          </button>
        </div>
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

      {isEmployee && taskLocked && (
        <p className="mt-2 text-[11px] text-slate-400">This task is completed, so the breakdown is read-only.</p>
      )}
    </div>
  );
}
