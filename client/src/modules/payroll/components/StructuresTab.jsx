// Salary structures (templates): which components a salary pays and how
// each is worked out from the gross. Editing one doesn't change salaries
// already assigned (each keeps its own copy).
import { useCallback, useState } from "react";
import { Plus, Trash2 } from "lucide-react";

import { payrollApi } from "../payrollApi";
import { useApi } from "../useApi";
import { CALCULATIONS, has, money, rupeesInput, toPaise } from "../payrollFormat";
import { Badge, Card, Empty, Field, Loading, Notice } from "../payrollUi";
import { buttonClass, errorNotice, inputClass } from "../payrollStyles";

const TEMPLATE_CALCULATIONS = { earning: ["fixed", "percent_of_basic", "percent_of_gross", "remainder"], deduction: ["fixed"] };

const lineText = (line) => {
  if (line.calculation === "fixed") return money(line.amount);
  if (line.calculation === "remainder") return "Remainder";
  return `${line.rate}% of ${line.calculation === "percent_of_basic" ? "Basic" : "Gross"}`;
};

const toForm = (template) => ({
  name: template?.name || "",
  description: template?.description || "",
  lines: (template?.lines || []).map((line) => ({ code: line.code, calculation: line.calculation, rate: line.rate || "", amount: line.calculation === "fixed" ? rupeesInput(line.amount) : "" })),
});

function TemplateForm({ template, components, companyId, onDone, onCancel }) {
  const [form, setForm] = useState(toForm(template));
  const [notice, setNotice] = useState(null);
  const [busy, setBusy] = useState(false);
  const usable = components.filter((c) => c.active && TEMPLATE_CALCULATIONS[c.type]?.length && (c.type === "earning" ? c.calculation !== "per_run" : c.calculation === "fixed"));
  const byCode = new Map(components.map((c) => [c.code, c]));

  const setLine = (index, patch) => setForm({ ...form, lines: form.lines.map((line, i) => (i === index ? { ...line, ...patch } : line)) });

  const save = async (event) => {
    event.preventDefault();
    const lines = [];
    for (const line of form.lines) {
      const out = { code: line.code, calculation: line.calculation };
      if (line.calculation === "fixed") {
        const paise = toPaise(line.amount);
        if (paise === null || paise < 0) {
          setNotice({ kind: "error", text: `${byCode.get(line.code)?.name || line.code}: enter an amount in rupees.` });
          return;
        }
        out.amount = paise;
      }
      if (line.calculation.startsWith("percent")) out.rate = line.rate;
      lines.push(out);
    }
    setBusy(true);
    setNotice(null);
    try {
      const body = { name: form.name, description: form.description, lines };
      const out = template ? await payrollApi.saveTemplate(template._id, body) : await payrollApi.addTemplate(companyId, body);
      onDone(out.message);
    } catch (error) {
      setNotice(errorNotice(error));
    } finally {
      setBusy(false);
    }
  };

  const unused = usable.filter((c) => !form.lines.some((line) => line.code === c.code));

  return (
    <form onSubmit={save} className="space-y-3 p-4">
      <Notice notice={notice} onClose={() => setNotice(null)} />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="Name">
          <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required maxLength={80} className={inputClass} />
        </Field>
        <Field label="Description">
          <input value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} maxLength={500} className={inputClass} />
        </Field>
      </div>
      <p className="text-xs text-slate-500">Needs a Basic line (fixed or % of gross) and exactly one earning that takes the remainder. Employer PF and ESI come from the statutory rules.</p>
      <div className="space-y-2">
        {form.lines.map((line, index) => {
          const component = byCode.get(line.code);
          return (
            <div key={line.code} className="grid grid-cols-1 items-end gap-2 rounded-xl border border-slate-200 p-2 sm:grid-cols-[1fr_1fr_1fr_auto]">
              <p className="text-sm font-semibold text-slate-700">
                {component?.name || line.code} <span className="text-xs font-normal text-slate-400">{component?.type}</span>
              </p>
              <select value={line.calculation} onChange={(e) => setLine(index, { calculation: e.target.value })} className={inputClass} aria-label="Calculation">
                {(TEMPLATE_CALCULATIONS[component?.type] || []).map((key) => (
                  <option key={key} value={key}>
                    {CALCULATIONS[key]}
                  </option>
                ))}
              </select>
              {line.calculation.startsWith("percent") ? (
                <input value={line.rate} onChange={(e) => setLine(index, { rate: e.target.value })} placeholder="Rate %" inputMode="decimal" className={inputClass} aria-label="Rate" />
              ) : line.calculation === "fixed" ? (
                <input value={line.amount} onChange={(e) => setLine(index, { amount: e.target.value })} placeholder="₹ a month" inputMode="decimal" className={inputClass} aria-label="Amount" />
              ) : (
                <span className="text-xs text-slate-500">Whatever is left of the gross</span>
              )}
              <button type="button" onClick={() => setForm({ ...form, lines: form.lines.filter((_, i) => i !== index) })} aria-label="Remove" className="rounded p-2 text-red-600 hover:bg-red-50">
                <Trash2 size={14} />
              </button>
            </div>
          );
        })}
      </div>
      {unused.length > 0 && (
        <select
          value=""
          onChange={(e) => {
            const component = byCode.get(e.target.value);
            if (component) setForm({ ...form, lines: [...form.lines, { code: component.code, calculation: TEMPLATE_CALCULATIONS[component.type].includes(component.calculation) ? component.calculation : "fixed", rate: component.rate || "", amount: rupeesInput(component.amount) }] });
          }}
          className={`${inputClass} sm:w-72`}
          aria-label="Add a component"
        >
          <option value="">+ Add a component</option>
          {unused.map((c) => (
            <option key={c.code} value={c.code}>
              {c.name} ({c.type})
            </option>
          ))}
        </select>
      )}
      <div className="flex gap-2">
        <button type="submit" disabled={busy} className={buttonClass.primary}>
          {busy ? "Saving..." : "Save structure"}
        </button>
        <button type="button" onClick={onCancel} className={buttonClass.secondary}>
          Cancel
        </button>
      </div>
    </form>
  );
}

export default function StructuresTab({ companyId, user }) {
  const { data, error, loading, reload } = useApi(
    useCallback(() => Promise.all([payrollApi.templates(companyId), payrollApi.components(companyId)]).then(([list, comps]) => ({ templates: list.templates || [], components: comps.components || [] })), [companyId])
  );
  const templates = data?.templates || [];
  const components = data?.components || [];
  const [notice, setNotice] = useState(null);
  const [editing, setEditing] = useState(null);
  const canManage = has(user, "salary.manage");

  const done = (message) => {
    setEditing(null);
    setNotice({ kind: "success", text: message });
    reload();
  };

  const action = async (id, key) => {
    setNotice(null);
    try {
      done((await payrollApi.templateAction(id, key)).message);
    } catch (error) {
      setNotice(errorNotice(error));
    }
  };

  return (
    <div className="space-y-4">
      <Notice notice={notice} onClose={() => setNotice(null)} />
      {error && <Notice notice={errorNotice(error, "Unable to load salary structures.")} />}
      <Card
        title="Salary structures"
        subtitle="Changing a structure doesn't change salaries already assigned: each keeps its own copy."
        actions={
          canManage && editing === null ? (
            <button type="button" onClick={() => setEditing("new")} className={buttonClass.primary}>
              <Plus size={15} /> New structure
            </button>
          ) : null
        }
      >
        {editing === "new" && <TemplateForm components={components} companyId={companyId} onDone={done} onCancel={() => setEditing(null)} />}
        {loading && !data ? (
          <Loading />
        ) : templates.length === 0 ? (
          <Empty title="No salary structures yet." text="Add one before assigning salaries." />
        ) : (
          <ul className="divide-y divide-slate-100">
            {templates.map((t) => (
              <li key={t._id} className="p-4">
                {editing === t._id ? (
                  <TemplateForm template={t} components={components} companyId={companyId} onDone={done} onCancel={() => setEditing(null)} />
                ) : (
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                    <div>
                      <p className="font-semibold text-slate-800">
                        {t.name} {t.isDefault && <Badge tone="bg-indigo-50 text-indigo-700">Default</Badge>} {!t.active && <Badge>Archived</Badge>}
                      </p>
                      {t.description && <p className="text-xs text-slate-500">{t.description}</p>}
                      <p className="mt-1 text-sm text-slate-600">{(t.lines || []).map((line) => `${line.name}: ${lineText(line)}`).join(" · ")}</p>
                    </div>
                    {canManage && (
                      <div className="flex flex-wrap gap-1.5">
                        <button type="button" onClick={() => setEditing(t._id)} className={buttonClass.small}>
                          Edit
                        </button>
                        {t.active && !t.isDefault && (
                          <button type="button" onClick={() => action(t._id, "make_default")} className={buttonClass.small}>
                            Make default
                          </button>
                        )}
                        {t.active && !t.isDefault && (
                          <button type="button" onClick={() => action(t._id, "archive")} className={buttonClass.small}>
                            Archive
                          </button>
                        )}
                        {!t.active && (
                          <button type="button" onClick={() => action(t._id, "restore")} className={buttonClass.small}>
                            Restore
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
