// Statutory rule sets (PF, ESI, PT, LWF, TDS) with effective dates, source
// and verification. A changed rule needs verifying again, by someone
// other than who changed it. Amounts in the parameters are paise.
import { useCallback, useState } from "react";
import { Plus, ShieldCheck } from "lucide-react";

import { payrollApi } from "../payrollApi";
import { useApi } from "../useApi";
import { dateTime, has } from "../payrollFormat";
import { Badge, Card, Field, Loading, Notice } from "../payrollUi";
import { buttonClass, errorNotice, inputClass } from "../payrollStyles";

const KINDS = ["PF", "ESI", "PT", "LWF", "TDS"];

function RuleForm({ rule, onDone, onCancel }) {
  const [form, setForm] = useState({
    kind: rule?.kind || "PT",
    state: rule?.state || "",
    effectiveFrom: rule?.effectiveFrom || "",
    source: rule?.source || "",
    params: JSON.stringify(rule?.params || {}, null, 2),
  });
  const [notice, setNotice] = useState(null);
  const [busy, setBusy] = useState(false);
  const stateWise = ["PT", "LWF"].includes(form.kind);

  const save = async (event) => {
    event.preventDefault();
    let params;
    try {
      params = JSON.parse(form.params);
    } catch {
      setNotice({ kind: "error", text: "Parameters must be valid JSON." });
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      const body = { effectiveFrom: form.effectiveFrom, source: form.source, params };
      const out = rule ? await payrollApi.saveRule(rule._id, body) : await payrollApi.addRule({ ...body, kind: form.kind, state: stateWise ? form.state : "" });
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
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
        <Field label="Kind">
          <select value={form.kind} disabled={Boolean(rule)} onChange={(e) => setForm({ ...form, kind: e.target.value })} className={inputClass}>
            {KINDS.map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
        </Field>
        {stateWise && (
          <Field label="State">
            <input value={form.state} disabled={Boolean(rule)} onChange={(e) => setForm({ ...form, state: e.target.value })} required className={inputClass} />
          </Field>
        )}
        <Field label="Effective from">
          <input type="date" value={form.effectiveFrom} onChange={(e) => setForm({ ...form, effectiveFrom: e.target.value })} required className={inputClass} />
        </Field>
        <Field label="Source" hint="Notification, circular or URL it comes from.">
          <input value={form.source} onChange={(e) => setForm({ ...form, source: e.target.value })} required maxLength={500} className={inputClass} />
        </Field>
      </div>
      <Field label="Parameters (JSON; amounts in paise, rates as text, e.g. &quot;12&quot;)">
        <textarea value={form.params} onChange={(e) => setForm({ ...form, params: e.target.value })} rows={10} className={`${inputClass} font-mono text-xs`} />
      </Field>
      {rule?.status === "verified" && <p className="text-xs text-amber-700">Saving a change makes this rule "Not verified" again.</p>}
      <div className="flex gap-2">
        <button type="submit" disabled={busy} className={buttonClass.primary}>
          {busy ? "Saving..." : "Save rule"}
        </button>
        <button type="button" onClick={onCancel} className={buttonClass.secondary}>
          Cancel
        </button>
      </div>
    </form>
  );
}

export default function StatutoryTab({ user }) {
  const [notice, setNotice] = useState(null);
  const [editing, setEditing] = useState(null);
  const [kind, setKind] = useState("");
  const { data, error, loading, reload } = useApi(useCallback(() => payrollApi.rules(kind ? { kind } : {}), [kind]));
  const rules = data?.rules || [];
  const canManage = has(user, "payroll.manage");
  const canVerify = has(user, "payroll.manage", "payroll.approve");

  const done = (message) => {
    setEditing(null);
    setNotice({ kind: "success", text: message });
    reload();
  };

  const verify = async (rule) => {
    if (!window.confirm(`Verify ${rule.kind}${rule.state ? ` ${rule.state}` : ""} from ${rule.effectiveFrom}? You confirm the values match the source.`)) return;
    setNotice(null);
    try {
      done((await payrollApi.verifyRule(rule._id, { version: rule.version })).message);
    } catch (error) {
      setNotice(errorNotice(error));
    }
  };

  const unverified = rules.filter((r) => r.status !== "verified").length;

  return (
    <div className="space-y-4">
      <Notice notice={notice} onClose={() => setNotice(null)} />
      {error && <Notice notice={errorNotice(error, "Unable to load statutory rules.")} />}
      {unverified > 0 && <Notice notice={{ kind: "warning", text: `${unverified} rule(s) are not verified. Payroll can't be approved with a rule that isn't verified (except on the development database, with a warning).` }} />}
      <Card
        title="Statutory rules"
        subtitle="Seeded with commonly published values, all marked Not verified. Check each against its source before verifying."
        actions={
          <>
            <select value={kind} onChange={(e) => setKind(e.target.value)} className={inputClass} aria-label="Filter by kind">
              <option value="">All kinds</option>
              {KINDS.map((k) => (
                <option key={k}>{k}</option>
              ))}
            </select>
            {canManage && editing === null && (
              <button type="button" onClick={() => setEditing("new")} className={buttonClass.primary}>
                <Plus size={15} /> New rule
              </button>
            )}
          </>
        }
      >
        {editing === "new" && <RuleForm onDone={done} onCancel={() => setEditing(null)} />}
        {loading && !data ? (
          <Loading />
        ) : (
          <ul className="divide-y divide-slate-100">
            {rules.map((rule) => (
              <li key={rule._id} className="p-4">
                {editing === rule._id ? (
                  <RuleForm rule={rule} onDone={done} onCancel={() => setEditing(null)} />
                ) : (
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-800">
                        {rule.kind}
                        {rule.state ? ` · ${rule.state}` : ""} <span className="text-sm font-normal text-slate-500">from {rule.effectiveFrom} · v{rule.version}</span>
                      </p>
                      <p className="mt-0.5">
                        {rule.status === "verified" ? (
                          <Badge tone="bg-green-50 text-green-700">
                            Verified by {rule.verifiedBy?.name || "someone"} on {dateTime(rule.verifiedAt)}
                          </Badge>
                        ) : (
                          <Badge tone="bg-amber-50 text-amber-700">Not verified</Badge>
                        )}
                      </p>
                      <p className="mt-1 break-words text-xs text-slate-500">Source: {rule.source}</p>
                      <details className="mt-1 text-xs">
                        <summary className="cursor-pointer text-slate-500">Parameters</summary>
                        <pre className="mt-1 overflow-x-auto rounded-lg bg-slate-50 p-2">{JSON.stringify(rule.params, null, 2)}</pre>
                      </details>
                    </div>
                    <div className="flex shrink-0 gap-1.5">
                      {canManage && (
                        <button type="button" onClick={() => setEditing(rule._id)} className={buttonClass.small}>
                          Edit
                        </button>
                      )}
                      {canVerify && rule.status !== "verified" && (
                        <button type="button" onClick={() => verify(rule)} className={buttonClass.small}>
                          <ShieldCheck size={13} /> Verify
                        </button>
                      )}
                    </div>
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
