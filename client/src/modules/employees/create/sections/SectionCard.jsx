// A titled card inside a section, and the "still needed" list at the end
// of each section (each item links to its field).
import { focusField } from "./focusField";

export function SectionCard({ title, description, children, aside }) {
  return (
    <section className="card space-y-4 p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-base font-semibold text-slate-900">{title}</h3>
          {description && <p className="mt-0.5 text-sm text-slate-500">{description}</p>}
        </div>
        {aside}
      </div>
      {children}
    </section>
  );
}

// items: [{ path, label, message, kind }] for this section (shown once
// the section has been touched or Review was opened).
export function StillNeeded({ items }) {
  if (!items?.length) return null;
  return (
    <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900" role="status">
      <p className="font-medium">Still to do in this section</p>
      <ul className="mt-1 list-disc pl-5">
        {items.map((item) => (
          <li key={`${item.kind}-${item.path}`}>
            <button type="button" className="text-left underline decoration-amber-400 underline-offset-2 hover:text-amber-950" onClick={() => focusField(item.path)}>
              {item.kind === "missing" ? item.message : `${item.label}: ${item.message}`}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
