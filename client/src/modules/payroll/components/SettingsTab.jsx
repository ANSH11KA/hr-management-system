// Company payroll settings: proration basis, rounding and pay day.
import { useEffect, useState } from "react";

import { payrollApi } from "../payrollApi";
import { dateTime } from "../payrollFormat";
import { Card, Field, Loading, Notice } from "../payrollUi";
import { buttonClass, errorNotice, inputClass } from "../payrollStyles";

const ROUNDING_MODES = [
  ["half_up", "Nearest (half up)"],
  ["up", "Always up"],
  ["down", "Always down"],
  ["none", "No rounding"],
];

export default function SettingsTab({ companyId }) {
  const [data, setData] = useState(null);
  const [form, setForm] = useState(null);
  const [notice, setNotice] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    payrollApi
      .settings(companyId)
      .then((out) => {
        if (!live) return;
        setData(out);
        setForm({ prorationBasis: out.settings.prorationBasis, mode: out.settings.rounding.mode, step: String(out.settings.rounding.step), paymentDay: String(out.settings.paymentDay) });
      })
      .catch((error) => live && setNotice(errorNotice(error, "Unable to load payroll settings.")));
    return () => {
      live = false;
    };
  }, [companyId]);

  const save = async (event) => {
    event.preventDefault();
    setBusy(true);
    setNotice(null);
    try {
      const out = await payrollApi.saveSettings(companyId, {
        prorationBasis: form.prorationBasis,
        rounding: { mode: form.mode, step: Number(form.step) },
        paymentDay: Number(form.paymentDay),
      });
      setNotice({ kind: "success", text: out.message });
    } catch (error) {
      setNotice(errorNotice(error));
    } finally {
      setBusy(false);
    }
  };

  if (!form) return notice ? <Notice notice={notice} /> : <Loading />;

  return (
    <Card title="Payroll settings" subtitle={`${data.company?.name || ""}${data.saved ? "" : " · using the defaults until saved"}. Changes apply to runs calculated afterwards; earlier runs keep their own copy.`}>
      <form onSubmit={save} className="space-y-4 p-4">
        <Notice notice={notice} onClose={() => setNotice(null)} />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Field label="Proration basis" hint="A month's salary is divided by this many days for paid days, joiners and leavers.">
            <select value={form.prorationBasis} onChange={(e) => setForm({ ...form, prorationBasis: e.target.value })} className={inputClass}>
              <option value="calendar">Calendar days of the month</option>
              <option value="26">Fixed 26 days</option>
              <option value="30">Fixed 30 days</option>
            </select>
          </Field>
          <Field label="Rounding of each line">
            <div className="flex gap-2">
              <select value={form.mode} onChange={(e) => setForm({ ...form, mode: e.target.value })} className={inputClass}>
                {ROUNDING_MODES.map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
              <select value={form.step} onChange={(e) => setForm({ ...form, step: e.target.value })} disabled={form.mode === "none"} className={inputClass} aria-label="Rounding step">
                <option value="100">to the rupee</option>
                <option value="1">to the paisa</option>
              </select>
            </div>
          </Field>
          <Field label="Pay day (next month)" hint="Shown on payslips: 1–28.">
            <input type="number" min={1} max={28} value={form.paymentDay} onChange={(e) => setForm({ ...form, paymentDay: e.target.value })} className={inputClass} />
          </Field>
        </div>
        <button type="submit" disabled={busy} className={buttonClass.primary}>
          {busy ? "Saving..." : "Save settings"}
        </button>
        {(data.history || []).length > 0 && (
          <ul className="space-y-1 border-t border-slate-100 pt-3 text-xs text-slate-500">
            {[...data.history].reverse().slice(0, 10).map((h, i) => (
              <li key={i}>
                {dateTime(h.at)}: {(h.changes || []).map((c) => `${c.field} ${JSON.stringify(c.from)} → ${JSON.stringify(c.to)}`).join(", ") || h.action || "changed"}
              </li>
            ))}
          </ul>
        )}
      </form>
    </Card>
  );
}
