import StatusBadge from "../../../../components/shared/StatusBadge";
import { identityCrossChecks } from "../../ocr/nameMatch";
import { micrCheck } from "../documentReads";

const BADGES = {
  match: { label: "Matches", tone: "ok" },
  mismatch: { label: "Mismatch", tone: "warn" },
  unknown: { label: "Can't compare", tone: "neutral" },
};

// Matches / Mismatch badges comparing what the documents said: Aadhaar vs
// PAN (name, date of birth), cheque holder vs the employee's name, and the
// cheque MICR vs the branch. ids: which checks to show.
export default function CrossChecks({ form, ids }) {
  const checks = [...identityCrossChecks(form.reads || {}, form.personal), micrCheck(form)]
    .filter(Boolean)
    .filter((check) => !ids || ids.includes(check.id));

  if (checks.length === 0) return null;

  return (
    <ul className="space-y-1.5" aria-label="Document cross-checks">
      {checks.map((check) => {
        const badge = BADGES[check.status] || BADGES.unknown;
        return (
          <li key={check.id} className="flex flex-wrap items-center gap-2 text-sm">
            <StatusBadge value={check.status} label={badge.label} tone={badge.tone} />
            <span className="text-slate-700">{check.label}</span>
            <span className="text-xs text-slate-500">{check.detail}</span>
          </li>
        );
      })}
    </ul>
  );
}
