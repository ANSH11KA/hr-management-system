// Company payroll settings: the payroll mode (simple or statutory), whether
// absences are deducted, proration basis, rounding and pay day. Switching
// the mode is confirmed in the page (never a browser popup) and recorded in
// the history below.
import { useEffect, useState } from "react";

import { payrollApi } from "../payrollApi";
import { MODE_LABELS, SIMPLE_MODE_NOTE, dateTime, settingChangeText } from "../payrollFormat";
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
  const [confirmMode, setConfirmMode] = useState(null); // the mode being switched to

  const load = (out) => {
    setData(out);
    setForm({ prorationBasis: out.settings.prorationBasis, mode: out.settings.rounding.mode, step: String(out.settings.rounding.step), paymentDay: String(out.settings.paymentDay), deductAbsences: Boolean(out.settings.deductAbsences) });
  };

  useEffect(() => {
    let live = true;
    payrollApi
      .settings(companyId)
      .then((out) => {
        if (live) load(out);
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
        ...(simple ? {} : { prorationBasis: form.prorationBasis, rounding: { mode: form.mode, step: Number(form.step) } }),
        paymentDay: Number(form.paymentDay),
        deductAbsences: form.deductAbsences,
      });
      setNotice({ kind: "success", text: out.message });
      load(await payrollApi.settings(companyId));
    } catch (error) {
      setNotice(errorNotice(error));
    } finally {
      setBusy(false);
    }
  };

  const switchMode = async () => {
    setBusy(true);
    setNotice(null);
    try {
      await payrollApi.saveSettings(companyId, { mode: confirmMode });
      load(await payrollApi.settings(companyId));
      setNotice({ kind: "success", text: `Payroll mode is now ${MODE_LABELS[confirmMode].toLowerCase()}. Recalculate any run not yet approved.` });
      setConfirmMode(null);
    } catch (error) {
      setNotice(errorNotice(error));
    } finally {
      setBusy(false);
    }
  };

  if (!form) return notice ? <Notice notice={notice} /> : <Loading />;
  const simple = data.settings.mode === "simple";
  const other = simple ? "statutory" : "simple";

  return (
    <Card title="Payroll settings" subtitle={`${data.company?.name || ""}${data.saved ? "" : " · using the defaults until saved"}. Changes apply to runs calculated afterwards; earlier runs keep their own copy.`}>
      <form onSubmit={save} className="space-y-4 p-4">
        <Notice notice={notice} onClose={() => setNotice(null)} />
        <div className="rounded-xl border border-slate-200 p-3" aria-labelledby="payroll-mode-title">
          <p id="payroll-mode-title" className="text-sm font-semibold text-slate-700">
            Payroll mode: <span data-testid="payroll-mode">{MODE_LABELS[data.settings.mode]}</span>
          </p>
          <p className="mt-1 text-xs text-slate-600">
            {simple
              ? `A fixed monthly salary less unpaid leave. ${SIMPLE_MODE_NOTE}; calendar days and whole rupees are always used.`
              : "PF, ESI, professional tax, LWF and TDS are worked out from the statutory rules, which must be verified before a run can be approved."}
          </p>
          {confirmMode ? (
            <div role="group" aria-label="Confirm the payroll mode" className="mt-3 space-y-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
              <p>
                {confirmMode === "simple"
                  ? "Switch to simple payroll? Runs calculated from now on apply no PF, ESI, professional tax, LWF or TDS. Locked payslips keep their own mode."
                  : "Switch to statutory payroll? Runs calculated from now on apply PF, ESI, professional tax, LWF and TDS. Check each employee's PF / ESI status, UAN and work location first, and have the statutory rules verified."}{" "}
                Any run not yet approved must be recalculated.
              </p>
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={switchMode} disabled={busy} className={buttonClass.primary}>
                  {busy ? "Switching..." : `Switch to ${MODE_LABELS[confirmMode].toLowerCase()}`}
                </button>
                <button type="button" onClick={() => setConfirmMode(null)} disabled={busy} className={buttonClass.secondary}>
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <button type="button" onClick={() => setConfirmMode(other)} className={`mt-3 ${buttonClass.secondary}`}>
              Switch to {MODE_LABELS[other].toLowerCase()}
            </button>
          )}
        </div>
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" checked={form.deductAbsences} onChange={(e) => setForm({ ...form, deductAbsences: e.target.checked })} className="mt-1" />
          <span>
            <span className="font-semibold text-slate-700">Deduct absences without leave</span>
            <span className="block text-xs text-slate-600">
              Off: only approved unpaid leave is deducted; working days with no attendance and no leave are listed as "not deducted" in each run. On: those days, and the missing half of a half day, are loss of pay.
            </span>
          </span>
        </label>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Field label="Proration basis" hint={simple ? "Simple mode always uses the calendar days of the month." : "A month's salary is divided by this many days for paid days, joiners and leavers."}>
            <select value={simple ? "calendar" : form.prorationBasis} disabled={simple} onChange={(e) => setForm({ ...form, prorationBasis: e.target.value })} className={inputClass}>
              <option value="calendar">Calendar days of the month</option>
              <option value="26">Fixed 26 days</option>
              <option value="30">Fixed 30 days</option>
            </select>
          </Field>
          <Field label="Rounding of each line">
            <div className="flex gap-2">
              <select value={simple ? "half_up" : form.mode} disabled={simple} onChange={(e) => setForm({ ...form, mode: e.target.value })} className={inputClass} aria-label="Rounding">
                {ROUNDING_MODES.map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
              <select value={form.step} onChange={(e) => setForm({ ...form, step: e.target.value })} disabled={simple || form.mode === "none"} className={inputClass} aria-label="Rounding step">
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
                {dateTime(h.at)}: {h.by?.name ? `${h.by.name}: ` : ""}
                {(h.changes || []).map(settingChangeText).join(", ") || h.action || "changed"}
              </li>
            ))}
          </ul>
        )}
      </form>
    </Card>
  );
}
