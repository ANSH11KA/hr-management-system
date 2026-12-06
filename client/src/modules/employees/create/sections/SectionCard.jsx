// A titled card inside a section, and the "still needed" list at the end
// of each section.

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

export function StillNeeded({ check }) {
  if (!check?.missing?.length) return null;
  return (
    <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900" role="status">
      <p className="font-medium">Still needed in this section</p>
      <ul className="mt-1 list-disc pl-5">
        {check.missing.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </div>
  );
}
