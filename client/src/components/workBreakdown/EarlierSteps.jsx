import { useState } from "react";
import { History } from "lucide-react";

import BreakdownStepRow from "../tasks/breakdown/BreakdownStepRow";

// Old one-level steps stored inside a task (before the work breakdown),
// shown read-only so nothing typed disappears (docs/WORK_BREAKDOWN.md, D1).
export default function EarlierSteps({ steps }) {
  const [openSteps, setOpenSteps] = useState({});
  const toggle = (id) => setOpenSteps((prev) => ({ ...prev, [id]: !prev[id] }));

  return (
    <div className="space-y-1">
      <p className="flex items-center gap-1.5 text-label font-semibold text-ink-label">
        <History size={14} className="text-ink-muted" />
        Earlier steps · {steps.length} (read-only, from the old breakdown)
      </p>
      <ol className="space-y-1.5">
        {steps.map((step, index) => {
          const id = step._id || index;
          return (
            <BreakdownStepRow key={id} step={step} index={index} open={Boolean(openSteps[id])} onToggle={() => toggle(id)} />
          );
        })}
      </ol>
    </div>
  );
}
