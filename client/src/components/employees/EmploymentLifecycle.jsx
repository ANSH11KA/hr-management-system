import { useEffect, useState } from "react";

import api, { errMsg } from "../../api";
import Alert from "../shared/Alert";
import FormField, { FieldGrid } from "../form/FormField";

// Employment lifecycle of one employee: stage, dates, history and HR
// actions (server: employees/services/lifecycleRules.js). The exit also
// needs the exit clearance complete (ExitClearance), or a reason to skip.
//   probation -> confirmed -> notice period -> exited
// The exit can be recorded only on or after the last working day; until
// then the employee serves notice and keeps working.

const STAGE_LABELS = {
  probation: "Probation",
  confirmed: "Confirmed",
  notice_period: "Notice period",
  exited: "Exited",
};

const STAGE_TONES = {
  probation: "bg-amber-50 text-amber-700 ring-amber-200",
  confirmed: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  notice_period: "bg-orange-50 text-orange-700 ring-orange-200",
  exited: "bg-slate-100 text-slate-600 ring-slate-200",
};

const EXIT_TYPES = [
  { value: "resignation", label: "Resignation" },
  { value: "termination", label: "Termination" },
  { value: "retirement", label: "Retirement" },
  { value: "contract_end", label: "End of contract" },
  { value: "absconding", label: "Absconding" },
  { value: "other", label: "Other" },
];

const exitTypeLabel = (value) => EXIT_TYPES.find((type) => type.value === value)?.label || value;

// Fields per action. Reason is required unless noted.
const ACTIONS = {
  confirm: {
    label: "Confirm",
    fields: [{ name: "effectiveDate", label: "Confirmation date", kind: "date", hint: "Empty: today." }],
    reasonRequired: false,
  },
  extend_probation: {
    label: "Extend probation",
    fields: [{ name: "probationEndDate", label: "New probation end", kind: "date", required: true }],
  },
  start_notice: {
    label: "Start notice period",
    fields: [
      { name: "noticeStartDate", label: "Notice from", kind: "date", hint: "Empty: today." },
      { name: "lastWorkingDate", label: "Last working day", kind: "date", required: true },
      { name: "exitType", label: "Exit type", kind: "select", required: true, options: EXIT_TYPES },
    ],
  },
  withdraw_notice: { label: "Withdraw notice", fields: [] },
  exit: {
    label: "Record exit",
    fields: [
      { name: "lastWorkingDate", label: "Last working day", kind: "date", required: true },
      { name: "exitType", label: "Exit type", kind: "select", required: true, options: EXIT_TYPES },
      {
        name: "clearanceOverride",
        label: "Skip the exit clearance because…",
        kind: "textarea",
        rows: 2,
        maxLength: 1000,
        fullWidth: true,
        hint: "Leave empty when the exit clearance is complete. Otherwise give the reason (at least 10 characters); it is kept in the history.",
      },
    ],
    note: "Exit sets the employee inactive and blocks their login.",
  },
  rejoin: {
    label: "Rejoin",
    fields: [
      { name: "rejoinDate", label: "Rejoining date", kind: "date", required: true, hint: "Recorded on or after this day." },
      {
        name: "stage",
        label: "Rejoins on",
        kind: "select",
        required: true,
        options: [
          { value: "probation", label: "Probation" },
          { value: "confirmed", label: "Confirmed" },
        ],
      },
      { name: "probationEndDate", label: "Probation ends", kind: "date", required: true, showIf: (values) => values.stage === "probation" },
    ],
    note: "A new stint: the joining date becomes the rejoining date, the earlier stint and its exit stay in the history, and the login works again.",
  },
};

const fmtDate = (value) => {
  if (!value) return "-";
  const [y, m, d] = value.slice(0, 10).split("-").map(Number);
  return new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" }).format(
    new Date(Date.UTC(y, m - 1, d))
  );
};

const initialValues = (action, view) => {
  if (action === "exit") {
    return { lastWorkingDate: view.lastWorkingDate || "", exitType: view.exitType || "resignation", clearanceOverride: "", reason: "" };
  }
  if (action === "start_notice") return { noticeStartDate: "", lastWorkingDate: "", exitType: "resignation", reason: "" };
  if (action === "rejoin") return { rejoinDate: "", stage: "probation", probationEndDate: "", reason: "" };
  return { reason: "" };
};

export default function EmploymentLifecycle({ employeeId, canManage = false, onChanged }) {
  const [view, setView] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [editor, setEditor] = useState(null); // { action, values, errors }
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let ignore = false;
    api
      .get(`/employees/${employeeId}/lifecycle`)
      .then(({ data }) => !ignore && setView(data))
      .catch((error) => !ignore && setLoadError(errMsg(error)));
    return () => {
      ignore = true;
    };
  }, [employeeId]);

  if (loadError) return <Alert msg={{ type: "error", text: loadError }} />;
  if (!view) return <p className="text-sm text-slate-500">Loading lifecycle…</p>;

  const setValue = (name, value) =>
    setEditor((current) => ({
      ...current,
      values: { ...current.values, [name]: value },
      errors: { ...current.errors, [name]: undefined },
    }));

  const submit = async (event) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setMsg(null);
    try {
      // Hidden fields (showIf) aren't sent.
      const visible = new Set(["reason", ...config.fields.filter((field) => !field.showIf || field.showIf(editor.values)).map((field) => field.name)]);
      const values = Object.fromEntries(Object.entries(editor.values).filter(([name]) => visible.has(name)));
      const { data } = await api.post(`/employees/${employeeId}/lifecycle`, { action: editor.action, ...values });
      setView(data);
      setMsg({ type: "success", text: `${ACTIONS[editor.action].label}: done.` });
      setEditor(null);
      onChanged?.();
    } catch (error) {
      const fields = error.response?.data?.fields;
      if (fields) setEditor((current) => ({ ...current, errors: fields }));
      setMsg({ type: "error", text: errMsg(error) });
    } finally {
      setBusy(false);
    }
  };

  const dates = [
    ["Probation ends", view.stage === "probation" ? view.probationEndDate : null],
    ["Confirmed on", view.confirmationDate],
    ["Notice from", view.stage === "notice_period" ? view.noticeStartDate : null],
    ["Last working day", ["notice_period", "exited"].includes(view.stage) ? view.lastWorkingDate : null],
    ["Exit type", ["notice_period", "exited"].includes(view.stage) && view.exitType ? exitTypeLabel(view.exitType) : null],
  ].filter(([, value]) => value);

  const config = editor ? ACTIONS[editor.action] : null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <span className={`rounded-full px-3 py-1 text-xs font-bold ring-1 ${STAGE_TONES[view.stage] || STAGE_TONES.confirmed}`}>
          {STAGE_LABELS[view.stage] || view.stage}
        </span>
        {dates.map(([label, value]) => (
          <span key={label} className="text-xs text-slate-500">
            {label}: <strong className="font-semibold text-slate-700">{label === "Exit type" ? value : fmtDate(value)}</strong>
          </span>
        ))}
      </div>

      {view.exitReason && ["notice_period", "exited"].includes(view.stage) && (
        <p className="text-sm text-slate-600">Reason: {view.exitReason}</p>
      )}

      <Alert msg={msg} />

      {canManage && view.actions?.length > 0 && !editor && (
        <div className="flex flex-wrap gap-2">
          {view.actions.map((action) => (
            <button
              key={action}
              type="button"
              className={action === "exit" ? "btn-secondary h-9 px-3 text-red-700" : "btn-secondary h-9 px-3"}
              onClick={() => {
                setMsg(null);
                setEditor({ action, values: initialValues(action, view), errors: {} });
              }}
            >
              {ACTIONS[action].label}
            </button>
          ))}
        </div>
      )}

      {editor && (
        <form onSubmit={submit} className="space-y-3 rounded-xl border border-slate-200 p-4" noValidate>
          <p className="text-sm font-semibold text-slate-800">{config.label}</p>
          <FieldGrid layout="grid">
            {config.fields.filter((field) => !field.showIf || field.showIf(editor.values)).map((field) => (
              <FormField
                key={field.name}
                field={field}
                value={editor.values[field.name] ?? ""}
                error={editor.errors[field.name]}
                onChange={setValue}
              />
            ))}
            <FormField
              field={{
                name: "reason",
                label: "Reason",
                kind: "textarea",
                rows: 2,
                maxLength: 1000,
                fullWidth: true,
                required: config.reasonRequired !== false && !(editor.action === "exit" && view.exitReason),
                hint: editor.action === "exit" && view.exitReason ? "Empty: keep the reason given with the notice." : undefined,
              }}
              value={editor.values.reason}
              error={editor.errors.reason}
              onChange={setValue}
            />
          </FieldGrid>
          {config.note && <p className="text-xs text-amber-700">{config.note}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-secondary h-9 px-3" onClick={() => setEditor(null)} disabled={busy}>
              Cancel
            </button>
            <button type="submit" className="btn-primary h-9 px-3" disabled={busy}>
              {busy ? "Saving…" : config.label}
            </button>
          </div>
        </form>
      )}

      {view.history?.length > 0 && (
        <ol className="space-y-1.5 border-l-2 border-slate-100 pl-4">
          {view.history.map((event) => (
            <li key={event._id || `${event.action}-${event.at}`} className="text-xs text-slate-600">
              <span className="font-semibold text-slate-700">{ACTIONS[event.action]?.label || event.action}</span>
              {" · "}
              {STAGE_LABELS[event.fromStage]} → {STAGE_LABELS[event.toStage]}
              {event.effectiveDate ? ` · ${fmtDate(event.effectiveDate)}` : ""}
              {event.reason ? ` · ${event.reason}` : ""}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
