// Salary components of a company: earnings, deductions and employer
// contributions; how each is worked out and whether it counts for tax, the
// PF wage and the ESI wage. Built-in (statutory, LOP, per-run) components
// keep their calculation.
import { useCallback, useState } from "react";
import { Plus } from "lucide-react";

import { payrollApi } from "../payrollApi";
import { useApi } from "../useApi";
import { CALCULATIONS, has, money, rupeesInput } from "../payrollFormat";
import { Badge, Card, Field, Loading, Notice } from "../payrollUi";
import { buttonClass, errorNotice, inputClass, tableClass } from "../payrollStyles";

const TYPE_LABEL = { earning: "Earning", deduction: "Deduction", employer_contribution: "Employer contribution" };
const CALCS = { earning: ["fixed", "percent_of_basic", "percent_of_gross", "remainder", "per_run"], deduction: ["fixed", "per_run"] };

const blank = { code: "", name: "", type: "earning", calculation: "fixed", rate: "", amount: "", taxable: true, pfWage: false, esiWage: true };

function ComponentForm({ component, companyId, onDone, onCancel }) {
  const [form, setForm] = useState(component ? { ...component, amount: rupeesInput(component.amount) } : blank);
  const [notice, setNotice] = useState(null);
  const [busy, setBusy] = useState(false);
  const system = Boolean(component?.system);
  const earning = form.type === "earning";

  const save = async (event) => {
    event.preventDefault();
    setBusy(true);
    setNotice(null);
    const body = { name: form.name, taxable: earning && form.taxable, pfWage: earning && form.pfWage, esiWage: earning && form.esiWage, active: form.active !== false };
    if (!component) Object.assign(body, { code: form.code, type: form.type });
    if (!system) Object.assign(body, { calculation: form.calculation, rate: form.rate, amount: form.amount === "" ? 0 : form.amount });
    try {
      const out = component ? await payrollApi.saveComponent(component._id, body) : await payrollApi.addComponent(companyId, body);
      onDone(out.message);
    } catch (error) {
      setNotice(errorNotice(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={save} className="space-y-3 bg-slate-50/60 p-4">
      <Notice notice={notice} onClose={() => setNotice(null)} />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Field label="Code" hint="Capital letters, digits, _; can't change later.">
          <input value={form.code} disabled={Boolean(component)} onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })} required className={inputClass} />
        </Field>
        <Field label="Name">
          <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required maxLength={60} className={inputClass} />
        </Field>
        <Field label="Type">
          <select value={form.type} disabled={Boolean(component)} onChange={(e) => setForm({ ...form, type: e.target.value, calculation: "fixed" })} className={inputClass}>
            <option value="earning">Earning</option>
            <option value="deduction">Deduction</option>
          </select>
        </Field>
        <Field label="Calculation" hint={system ? "Built in: can't change." : ""}>
          <select value={form.calculation} disabled={system} onChange={(e) => setForm({ ...form, calculation: e.target.value })} className={inputClass}>
            {(system ? [form.calculation] : CALCS[form.type] || []).map((key) => (
              <option key={key} value={key}>
                {CALCULATIONS[key] || key}
              </option>
            ))}
          </select>
        </Field>
        {!system && form.calculation.startsWith("percent") && (
          <Field label="Rate (%)">
            <input value={form.rate} onChange={(e) => setForm({ ...form, rate: e.target.value })} inputMode="decimal" className={inputClass} />
          </Field>
        )}
        {!system && form.calculation === "fixed" && (
          <Field label="Default amount (₹ a month)">
            <input value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} inputMode="decimal" className={inputClass} />
          </Field>
        )}
      </div>
      {earning && (
        <div className="flex flex-wrap gap-4 text-sm">
          {[
            ["taxable", "Taxable"],
            ["pfWage", "Counts for PF wage"],
            ["esiWage", "Counts for ESI wage"],
          ].map(([key, label]) => (
            <label key={key} className="flex items-center gap-2">
              <input type="checkbox" checked={Boolean(form[key])} onChange={(e) => setForm({ ...form, [key]: e.target.checked })} />
              {label}
            </label>
          ))}
        </div>
      )}
      {component && (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={form.active !== false} onChange={(e) => setForm({ ...form, active: e.target.checked })} />
          Active
        </label>
      )}
      <div className="flex gap-2">
        <button type="submit" disabled={busy} className={buttonClass.primary}>
          {busy ? "Saving..." : "Save component"}
        </button>
        <button type="button" onClick={onCancel} className={buttonClass.secondary}>
          Cancel
        </button>
      </div>
    </form>
  );
}

const how = (c) => {
  if (c.calculation === "fixed") return `${CALCULATIONS.fixed}${c.amount ? ` ${money(c.amount)}` : ""}`;
  if (c.calculation.startsWith("percent")) return `${c.rate}${CALCULATIONS[c.calculation]}`;
  return CALCULATIONS[c.calculation] || c.calculation;
};

export default function ComponentsTab({ companyId, user }) {
  const { data, error, loading, reload } = useApi(useCallback(() => payrollApi.components(companyId), [companyId]));
  const components = data?.components || [];
  const [notice, setNotice] = useState(null);
  const [editing, setEditing] = useState(null);
  const canManage = has(user, "salary.manage");

  const done = (message) => {
    setEditing(null);
    setNotice({ kind: "success", text: message });
    reload();
  };

  return (
    <div className="space-y-4">
      <Notice notice={notice} onClose={() => setNotice(null)} />
      {error && <Notice notice={errorNotice(error, "Unable to load components.")} />}
      <Card
        title="Salary components"
        actions={
          canManage && editing === null ? (
            <button type="button" onClick={() => setEditing("new")} className={buttonClass.primary}>
              <Plus size={15} /> New component
            </button>
          ) : null
        }
      >
        {editing === "new" && <ComponentForm companyId={companyId} onDone={done} onCancel={() => setEditing(null)} />}
        {loading && !data ? (
          <Loading />
        ) : (
          <div className={tableClass.wrap}>
            <table className={`${tableClass.table} min-w-[760px]`}>
              <thead className={tableClass.head}>
                <tr>
                  <th className={tableClass.th}>Component</th>
                  <th className={tableClass.th}>Type</th>
                  <th className={tableClass.th}>Calculation</th>
                  <th className={tableClass.th}>Counts for</th>
                  <th className={tableClass.th} />
                </tr>
              </thead>
              <tbody>
                {components.map((c) =>
                  editing === c._id ? (
                    <tr key={c._id} className={tableClass.row}>
                      <td colSpan={5}>
                        <ComponentForm component={c} companyId={companyId} onDone={done} onCancel={() => setEditing(null)} />
                      </td>
                    </tr>
                  ) : (
                    <tr key={c._id} className={tableClass.row}>
                      <td className={tableClass.td}>
                        <p className="font-semibold text-slate-800">
                          {c.name} {!c.active && <Badge>Off</Badge>} {c.system && <Badge tone="bg-slate-50 text-slate-500">Built in</Badge>}
                        </p>
                        <p className="text-xs text-slate-400">{c.code}</p>
                      </td>
                      <td className={tableClass.td}>{TYPE_LABEL[c.type]}</td>
                      <td className={tableClass.td}>{how(c)}</td>
                      <td className={tableClass.td}>{[c.taxable && "Tax", c.pfWage && "PF wage", c.esiWage && "ESI wage"].filter(Boolean).join(", ") || "—"}</td>
                      <td className={`${tableClass.td} text-right`}>
                        {canManage && c.type !== "employer_contribution" && (
                          <button type="button" onClick={() => setEditing(c._id)} className={buttonClass.small}>
                            Edit
                          </button>
                        )}
                      </td>
                    </tr>
                  )
                )}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
