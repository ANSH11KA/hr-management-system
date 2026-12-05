import { Info, TriangleAlert } from "lucide-react";

const VARIANTS = {
  info: {
    Icon: Info,
    className: "border-indigo-200 bg-indigo-50 text-indigo-900",
    iconClass: "text-indigo-600",
  },
  warning: {
    Icon: TriangleAlert,
    className: "border-amber-200 bg-tone-warn-bg text-tone-warn-fg",
    iconClass: "text-tone-warn-fg",
  },
};

export default function InfoBanner({ variant = "info", title, children, className = "" }) {
  const { Icon, className: tone, iconClass } = VARIANTS[variant] || VARIANTS.info;

  return (
    <div role="note" className={`flex gap-3 rounded-lg border px-4 py-3 text-sm ${tone} ${className}`}>
      <Icon size={18} aria-hidden="true" className={`mt-0.5 shrink-0 ${iconClass}`} />
      <div className="min-w-0 space-y-0.5">
        {title && <p className="font-semibold">{title}</p>}
        {children && <div className="leading-relaxed">{children}</div>}
      </div>
    </div>
  );
}
