import { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";

import api, { errMsg } from "../../api";
import Alert from "../shared/Alert";

// HR: the levels a new leave request passes through
// (GET / PUT /leave-policy/approval-chain). No levels = the manager, or HR
// when there is none. Requests already submitted keep their chain.

const LEVEL_OPTIONS = [
  { value: "reporting_manager", label: "Reporting manager" },
  { value: "functional_manager", label: "Functional manager (skipped when none)" },
  { value: "hr", label: "HR" },
  { value: "role", label: "A role…" },
];
const MAX_LEVELS = 5;

export default function ApprovalChainSettings() {
  const [levels, setLevels] = useState(null);
  const [roles, setRoles] = useState([]);
  const [summary, setSummary] = useState("");
  const [msg, setMsg] = useState(null);
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);

  const apply = (data) => {
    setLevels(data.chain.map((level) => ({ kind: level.kind, role: level.role || "" })));
    setRoles(data.roles || []);
    setSummary(data.summary);
  };

  useEffect(() => {
    let ignore = false;
    api
      .get("/leave-policy/approval-chain")
      .then(({ data }) => !ignore && apply(data))
      .catch((error) => !ignore && setMsg({ type: "error", text: errMsg(error) }));
    return () => {
      ignore = true;
    };
  }, []);

  const change = (index, fields) => {
    setLevels((list) => list.map((level, i) => (i === index ? { ...level, ...fields } : level)));
    setErrors({});
  };
  const move = (index, by) =>
    setLevels((list) => {
      const next = [...list];
      [next[index], next[index + by]] = [next[index + by], next[index]];
      return next;
    });
  const remove = (index) => setLevels((list) => list.filter((_, i) => i !== index));
  const add = () => setLevels((list) => [...list, { kind: "reporting_manager", role: "" }]);

  const save = async () => {
    if (busy) return;
    setBusy(true);
    setMsg(null);
    setErrors({});
    try {
      const chain = levels.map((level) => (level.kind === "role" ? { kind: "role", role: level.role } : { kind: level.kind }));
      const { data } = await api.put("/leave-policy/approval-chain", { chain });
      apply(data);
      setMsg({ type: "ok", text: "Saved. New leave requests use this chain; requests already submitted keep theirs." });
    } catch (error) {
      setErrors(error.response?.data?.fields || {});
      setMsg({ type: "error", text: errMsg(error) });
    } finally {
      setBusy(false);
    }
  };

  if (levels === null) return msg ? <Alert msg={msg} /> : <p className="text-sm text-slate-500">Loading…</p>;

  return (
    <div className="space-y-3">
      <p className="text-sm text-slate-600">
        Current: <strong>{summary}</strong>
      </p>
      {levels.length === 0 ? (
        <p className="rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-600">
          No levels: each request goes to the applicant's manager (anyone above them can decide), or to HR when there is none.
        </p>
      ) : (
        <ol className="space-y-2">
          {levels.map((level, index) => {
            const error = errors[`approvalChain.${index}`];
            return (
              <li key={index} className="flex flex-wrap items-center gap-2">
                <span className="w-16 text-xs font-semibold text-slate-500">Level {index + 1}</span>
                <select
                  className="field-control h-10 w-64"
                  value={level.kind}
                  aria-label={`Level ${index + 1} approver`}
                  onChange={(event) => change(index, { kind: event.target.value, role: "" })}
                >
                  {LEVEL_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
                {level.kind === "role" && (
                  <select
                    className="field-control h-10 w-56"
                    value={level.role}
                    aria-label={`Level ${index + 1} role`}
                    onChange={(event) => change(index, { role: event.target.value })}
                  >
                    <option value="">Choose a role</option>
                    {roles.map((role) => (
                      <option key={role._id} value={role._id}>
                        {role.name}
                      </option>
                    ))}
                  </select>
                )}
                <button type="button" className="btn-secondary h-10 px-2" onClick={() => move(index, -1)} disabled={index === 0} aria-label="Move up">
                  <ArrowUp size={16} aria-hidden="true" />
                </button>
                <button type="button" className="btn-secondary h-10 px-2" onClick={() => move(index, 1)} disabled={index === levels.length - 1} aria-label="Move down">
                  <ArrowDown size={16} aria-hidden="true" />
                </button>
                <button type="button" className="btn-secondary h-10 px-2 text-rose-600" onClick={() => remove(index)} aria-label="Remove level">
                  <Trash2 size={16} aria-hidden="true" />
                </button>
                {error && <span className="w-full pl-16 text-xs text-rose-600">{error}</span>}
              </li>
            );
          })}
        </ol>
      )}
      <p className="text-xs text-slate-500">
        HR can decide any level in place of its approver (shown as "by HR"), except the manager level of an HR colleague's own leave.
      </p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn-secondary h-10 px-4" onClick={add} disabled={levels.length >= MAX_LEVELS}>
          <Plus size={16} aria-hidden="true" /> Add level
        </button>
        <button type="button" className="btn-primary h-10 px-4" onClick={save} disabled={busy}>
          Save chain
        </button>
      </div>
      <Alert msg={msg} />
    </div>
  );
}
