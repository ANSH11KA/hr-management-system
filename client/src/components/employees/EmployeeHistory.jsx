import { useEffect, useState } from "react";
import { Link } from "react-router-dom";

import api, { errMsg } from "../../api";

// An employee's history (GET /employees/:id/history): transfers,
// promotions, corrections of mistakes and lifecycle actions, newest first.

const FIELD_LABELS = {
  company: "Company",
  businessUnit: "Business unit",
  department: "Department",
  subDepartment: "Sub-department",
  designation: "Designation",
  jobLevel: "Job level",
  location: "Location",
  reportingManager: "Reporting manager",
  functionalManager: "Functional manager",
  projectManagers: "Project managers",
  siteManager: "Site manager",
};

const KIND = {
  transfer: { label: "Transfer", tone: "bg-indigo-50 text-indigo-700 ring-indigo-200" },
  promotion: { label: "Promotion", tone: "bg-emerald-50 text-emerald-700 ring-emerald-200" },
  correction: { label: "Correction", tone: "bg-amber-50 text-amber-800 ring-amber-200" },
  lifecycle: { label: "Lifecycle", tone: "bg-slate-100 text-slate-700 ring-slate-200" },
};

const LIFECYCLE_LABELS = {
  confirm: "Confirmed",
  extend_probation: "Probation extended",
  start_notice: "Notice period started",
  withdraw_notice: "Notice withdrawn",
  exit: "Exit recorded",
  rejoin: "Rejoined",
};

const STAGES = { probation: "Probation", confirmed: "Confirmed", notice_period: "Notice period", exited: "Exited" };

const formatDate = (value) => {
  if (!value) return "";
  const date = typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T00:00:00+05:30`) : new Date(value);
  return new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Kolkata" }).format(date);
};

// A populated reference (or list of them) as text.
const nameOf = (value) => {
  if (Array.isArray(value)) return value.length ? value.map(nameOf).join(", ") : "None";
  if (!value) return "None";
  if (typeof value !== "object") return "(removed)";
  return value.name || value.user?.name || value.employeeId || "(unnamed)";
};

function Change({ field, from, to }) {
  return (
    <li>
      <span className="font-medium text-slate-700">{FIELD_LABELS[field] || field}:</span> {nameOf(from)} <span aria-hidden="true">→</span>
      <span className="sr-only">to</span> <span className="font-medium text-slate-900">{nameOf(to)}</span>
    </li>
  );
}

// showTransfersLink: HR's view (the hint about where changes are made).
export default function EmployeeHistory({ employeeId, reloadKey = 0, showTransfersLink = true }) {
  const [state, setState] = useState({ key: null, events: [], error: "" });
  const key = `${employeeId}|${reloadKey}`;

  useEffect(() => {
    let ignore = false;
    api
      .get(`/employees/${employeeId}/history`)
      .then((response) => !ignore && setState({ key, events: response.data.events || [], error: "" }))
      .catch((error) => !ignore && setState({ key, events: [], error: errMsg(error) }));
    return () => {
      ignore = true;
    };
  }, [employeeId, key]);

  if (state.key !== key) return <p className="text-sm text-slate-500">Loading history…</p>;
  if (state.error) return <p className="text-sm text-red-600">{state.error}</p>;

  return (
    <div className="space-y-3">
      {showTransfersLink && (
        <p className="text-xs text-slate-500">
          Changes of company, location, department, designation and managers go through{" "}
          <Link to="/organization/transfers" className="font-semibold text-indigo-600 hover:text-indigo-800">
            Transfers
          </Link>{" "}
          (a transfer, a promotion, or Correct a mistake).
        </p>
      )}
      {state.events.length === 0 ? (
        <p className="text-sm text-slate-500">No changes recorded yet.</p>
      ) : (
        <ol className="space-y-3 border-l-2 border-slate-200 pl-4">
          {state.events.map((event) => {
            const kind = KIND[event.kind] || KIND.transfer;
            return (
              <li key={`${event.kind}-${event.id}`} className="relative">
                <span className="absolute -left-[1.4rem] top-1.5 h-2.5 w-2.5 rounded-full bg-slate-300 ring-4 ring-white" aria-hidden="true" />
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ring-1 ${kind.tone}`}>{kind.label}</span>
                  <span className="text-sm font-semibold text-slate-800">
                    {event.kind === "lifecycle" ? LIFECYCLE_LABELS[event.type] || event.type : event.type}
                  </span>
                  <span className="text-xs text-slate-500">
                    {formatDate(event.effectiveDate || event.at)}
                    {event.by?.name ? ` · by ${event.by.name}` : ""}
                    {event.reference ? ` · ${event.reference}` : ""}
                  </span>
                </div>
                {event.kind === "lifecycle" ? (
                  event.fromStage !== event.toStage && (
                    <p className="mt-1 text-sm text-slate-600">
                      {STAGES[event.fromStage] || event.fromStage} → {STAGES[event.toStage] || event.toStage}
                    </p>
                  )
                ) : (
                  <ul className="mt-1 space-y-0.5 text-sm text-slate-600">
                    {event.changed.map((field) => (
                      <Change key={field} field={field} from={event.from?.[field]} to={event.to?.[field]} />
                    ))}
                  </ul>
                )}
                {event.reason && <p className="mt-1 text-xs text-slate-500">“{event.reason}”</p>}
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
