import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { tones } from "./utils";
import { Sparkline } from "./SparkLine";

// Small card: label, value, 7-day graph. Hover reveals the explanation and a link to the detail page.
export function StatCard({ label, value, icon: Icon, tone = "indigo", to, trend, description }) {
  const t = tones[tone] || tones.indigo;
  const pts = Array.isArray(trend) ? trend.map(Number).filter(Number.isFinite) : [];
  const avg = pts.length ? pts.reduce((a, b) => a + b, 0) / pts.length : null;

  return (
    <Link to={to} className="group relative block overflow-hidden rounded-xl border border-slate-200 bg-white p-3 shadow-sm transition hover:-translate-y-0.5 hover:border-indigo-300 hover:shadow-md focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500">
      <div className="flex items-center gap-2">
        <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${t.icon}`}><Icon size={15} /></span>
        <p className="truncate text-xs font-medium text-slate-500">{label}</p>
      </div>
      <p className="mt-1.5 truncate text-xl font-bold text-slate-900">{value ?? 0}</p>
      <Sparkline data={trend} color={t.line} />

      <div className="absolute inset-0 flex flex-col justify-between bg-white/95 p-3 opacity-0 transition group-hover:opacity-100 group-focus-visible:opacity-100">
        <p className="text-xs leading-4 text-slate-600">{description}</p>
        {avg !== null && (
          <p className="text-[11px] text-slate-500">7-day avg {avg.toFixed(1)} · high {Math.max(...pts)} · low {Math.min(...pts)}</p>
        )}
        <span className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600">View details <ArrowRight size={12} /></span>
      </div>
    </Link>
  );
}