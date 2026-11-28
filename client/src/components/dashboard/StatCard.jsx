import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { tones } from "./utils";
import { Sparkline } from "./SparkLine";


export function StatCard({ label, value, icon: Icon, tone = "indigo", to, trend }) {
  const t = tones[tone] || tones.indigo;
  return (
    <Link
      to={to}
      className="group rounded-xl border border-slate-200 bg-white p-3 shadow-sm transition hover:border-indigo-300 hover:shadow-md focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
    >
      <div className="flex items-center justify-between gap-2">
        <p className="truncate text-xs font-medium text-slate-500">{label}</p>
        <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${t.icon}`}><Icon size={16} /></span>
      </div>
      <div className="mt-1 flex items-end justify-between">
        <p className="text-2xl font-bold text-slate-900">{value ?? 0}</p>
        <ArrowRight size={14} className="mb-1 text-slate-300 transition group-hover:translate-x-1 group-hover:text-indigo-600" />
      </div>
      <Sparkline data={trend} color={t.line} />
    </Link>
  );
}