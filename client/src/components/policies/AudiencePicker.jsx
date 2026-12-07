import { AUDIENCE_LABELS, POLICY_AUDIENCE_KEYS, audienceSummary, normaliseAudience } from "./audience";

// Who a policy or announcement is for (audience.js). keys: the lists to
// offer (policies: companies, departments, locations; announcements also
// business units).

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

export default function AudiencePicker({ value, onChange, options, keys = POLICY_AUDIENCE_KEYS, disabled = false }) {
  const audience = normaliseAudience(value, keys);
  const toggle = (key) => (id) => {
    const list = audience[key];
    onChange({ ...audience, [key]: list.includes(id) ? list.filter((x) => x !== id) : [...list, id] });
  };

  return (
    <div className="space-y-2">
      <p className="text-xs text-gray-500">
        Leave everything unticked for everyone. Ticks in more than one list must all match. Now: <b>{audienceSummary(audience, options, keys)}</b>
      </p>
      {options.error && <p className="text-xs text-red-600">Couldn't load the lists: {options.error}</p>}
      <div className={`grid gap-3 ${keys.length > 3 ? "md:grid-cols-2 xl:grid-cols-4" : "md:grid-cols-3"}`}>
        {keys.map((key) => (
          <CheckList key={key} title={AUDIENCE_LABELS[key]} items={options[key] || []} selected={audience[key]} onToggle={toggle(key)} disabled={disabled} />
        ))}
      </div>
    </div>
  );
}
