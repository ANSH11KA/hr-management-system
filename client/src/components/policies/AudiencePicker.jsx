import { audienceSummary, normaliseAudience } from "./audience";

// Who a policy (or announcement) is for (audience.js).

function CheckList({ title, items, selected, onToggle, disabled }) {
  const shown = items.filter((item) => item.active || selected.includes(String(item.id)));
  return (
    <fieldset className="min-w-0">
      <legend className="mb-1 text-xs font-semibold uppercase tracking-wide text-gray-500">{title}</legend>
      <div className="max-h-40 space-y-1 overflow-y-auto rounded-lg border border-gray-200 bg-white p-2">
        {shown.length === 0 && <p className="text-xs text-gray-400">None set up.</p>}
        {shown.map((item) => (
          <label key={item.id} className="flex items-center gap-2 text-sm text-gray-700">
            <input type="checkbox" checked={selected.includes(String(item.id))} onChange={() => onToggle(String(item.id))} disabled={disabled} />
            <span className="truncate">
              {item.label}
              {!item.active && <span className="ml-1 text-xs text-gray-400">(inactive)</span>}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export default function AudiencePicker({ value, onChange, options, disabled = false }) {
  const audience = normaliseAudience(value);
  const toggle = (key) => (id) => {
    const list = audience[key];
    onChange({ ...audience, [key]: list.includes(id) ? list.filter((x) => x !== id) : [...list, id] });
  };

  return (
    <div className="space-y-2">
      <p className="text-xs text-gray-500">
        Leave everything unticked for everyone. Ticks in more than one list must all match. Now: <b>{audienceSummary(audience, options)}</b>
      </p>
      {options.error && <p className="text-xs text-red-600">Couldn't load the lists: {options.error}</p>}
      <div className="grid gap-3 md:grid-cols-3">
        <CheckList title="Companies" items={options.companies} selected={audience.companies} onToggle={toggle("companies")} disabled={disabled} />
        <CheckList title="Departments" items={options.departments} selected={audience.departments} onToggle={toggle("departments")} disabled={disabled} />
        <CheckList title="Locations" items={options.locations} selected={audience.locations} onToggle={toggle("locations")} disabled={disabled} />
      </div>
    </div>
  );
}
