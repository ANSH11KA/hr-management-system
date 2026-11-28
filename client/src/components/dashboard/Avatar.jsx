export function Avatar({ name }) {
  const s = String(name || "E").trim().split(/\s+/).slice(0, 2).map(p => p[0]).join("").toUpperCase();
  return <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-indigo-50 text-xs font-bold text-indigo-700">{s}</div>;
}