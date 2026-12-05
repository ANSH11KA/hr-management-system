import { CircleCheck, CircleAlert, CircleDashed } from "lucide-react";

import { SECTION_STATUS_LABELS } from "../../config/companySections";

const ICONS = {
  complete: { Icon: CircleCheck, className: "text-emerald-600" },
  needs_attention: { Icon: CircleAlert, className: "text-amber-600" },
  not_started: { Icon: CircleDashed, className: "text-slate-400" },
};

export default function SectionStatusIcon({ status = "not_started", size = 18 }) {
  const key = ICONS[status] ? status : "not_started";
  const { Icon, className } = ICONS[key];
  const label = SECTION_STATUS_LABELS[key];

  return (
    <span className={`inline-flex shrink-0 ${className}`} title={label}>
      <Icon size={size} aria-hidden="true" />
      <span className="sr-only">{label}</span>
    </span>
  );
}
