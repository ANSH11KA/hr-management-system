// Permissions as checkboxes grouped by module, with plain descriptions.
// Sensitive permissions are marked; permissions the signed-in user doesn't
// hold can't be ticked (the server refuses them too).
import { useState } from "react";
import { ChevronDown, ChevronRight, ShieldAlert } from "lucide-react";

// Notes shown under a permission, for what its name doesn't say.
const NOTES = {
  "organization.company.manage": "There is no read-only access to company profiles yet: this permission also allows editing them.",
};

export default function PermissionPicker({ groups, selected, onChange, readOnly = false, held = null }) {
  const [open, setOpen] = useState(() => new Set(groups.filter((g) => g.permissions.some((p) => selected.includes(p.code))).map((g) => g.module)));
  const toggleGroup = (module) =>
    setOpen((previous) => {
      const next = new Set(previous);
      if (next.has(module)) next.delete(module);
      else next.add(module);
      return next;
    });
  const canTick = (code) => !held || held.includes(code) || selected.includes(code);
  const toggle = (code) => onChange(selected.includes(code) ? selected.filter((c) => c !== code) : [...selected, code]);

  return (
    <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
      {groups.map((group) => {
        const count = group.permissions.filter((p) => selected.includes(p.code)).length;
        const isOpen = open.has(group.module);
        return (
          <div key={group.module}>
            <button type="button" onClick={() => toggleGroup(group.module)} className="flex w-full items-center justify-between px-4 py-2.5 text-left text-sm font-semibold text-slate-700 hover:bg-slate-50" aria-expanded={isOpen}>
              <span className="flex items-center gap-2">
                {isOpen ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                {group.label}
              </span>
              <span className="text-xs font-normal text-slate-500">
                {count} of {group.permissions.length}
              </span>
            </button>
            {isOpen && (
              <ul className="space-y-1 px-4 pb-3">
                {group.permissions.map((p) => {
                  const disabled = readOnly || !canTick(p.code);
                  return (
                    <li key={p.code}>
                      <label className={`flex items-start gap-3 rounded-lg p-2 ${disabled ? "opacity-70" : "cursor-pointer hover:bg-slate-50"}`}>
                        <input type="checkbox" className="mt-1" checked={selected.includes(p.code)} disabled={disabled} onChange={() => toggle(p.code)} />
                        <span className="min-w-0">
                          <span className="flex flex-wrap items-center gap-2 text-sm font-medium text-slate-800">
                            {p.name}
                            {p.sensitive && (
                              <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">
                                <ShieldAlert size={12} /> Sensitive
                              </span>
                            )}
                          </span>
                          <span className="block text-xs text-slate-500">{p.description}</span>
                          {NOTES[p.code] && <span className="mt-0.5 block text-xs font-medium text-amber-700">{NOTES[p.code]}</span>}
                          <span className="block font-mono text-[11px] text-slate-400">
                            {p.code}
                            {!readOnly && !canTick(p.code) ? " · you don't hold this" : ""}
                          </span>
                        </span>
                      </label>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        );
      })}
    </div>
  );
}
