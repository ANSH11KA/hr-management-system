
import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";

export function ListCard({ title, subtitle, empty, items = [], render, link }) {
  return (
    <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
      <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-4 py-3">
        <div className="min-w-0">
          <h2 className="text-sm font-bold text-slate-900">{title}</h2>
          {subtitle && <p className="text-xs text-slate-500">{subtitle}</p>}
        </div>
        {link && (
          <Link to={link} className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 hover:text-indigo-800">
            View all <ArrowRight size={13} />
          </Link>
        )}
      </div>
      {items.length === 0 ? (
        <p className="px-4 py-8 text-center text-xs text-slate-400">{empty}</p>
      ) : (
        <ul className="divide-y divide-slate-100 px-4">
          {items.map((it, i) => (
            <li key={it._id || i} className="flex items-center justify-between gap-3 py-3">{render(it)}</li>
          ))}
        </ul>
      )}
    </section>
  );
}