import { UserRound, LifeBuoy } from "lucide-react";

import { formatDateTime, helpRequestLabel, personName } from "./breakdownUtils";

// Who added a step and who last changed it. Steps saved before this was
// recorded show "not recorded".
export function StepAuthor({ step }) {
  const author = personName(step.createdBy);
  const editor = personName(step.updatedBy);
  const changedLater =
    editor &&
    step.updatedAt &&
    (editor !== author || String(step.updatedAt) !== String(step.createdAt));

  return (
    <p className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-slate-500">
      <UserRound size={12} className="shrink-0 text-slate-400" aria-hidden="true" />
      {author ? (
        <span>
          Added by <span className="font-semibold text-slate-700">{author}</span>
          {step.createdAt && <> · {formatDateTime(step.createdAt)}</>}
        </span>
      ) : (
        <span>Added by: not recorded</span>
      )}
      {changedLater && (
        <span>
          · last changed by <span className="font-semibold text-slate-700">{editor}</span> · {formatDateTime(step.updatedAt)}
        </span>
      )}
    </p>
  );
}

// Whether a help request covers the step, and its helper and status.
export function StepHelp({ step }) {
  const linked = Boolean(step.helpRequest);
  const info = step.helpRequestInfo;

  return (
    <p className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
      <LifeBuoy size={12} className={`shrink-0 ${linked ? "text-blue-600" : "text-slate-400"}`} aria-hidden="true" />
      {linked ? (
        <span>
          Help taken:{" "}
          <span className="font-semibold text-slate-700">
            {info ? helpRequestLabel(info) : "linked help request"}
          </span>
          {info?.reason && <span className="text-slate-400"> · “{info.reason}”</span>}
        </span>
      ) : (
        <span>No help taken</span>
      )}
    </p>
  );
}
