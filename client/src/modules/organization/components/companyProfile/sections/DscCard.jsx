import { useEffect, useRef, useState } from "react";
import { Copy, Eye, History, KeyRound, Search } from "lucide-react";

import StatusBadge from "../../../../../components/shared/StatusBadge";
import { errMsg } from "../../../../../api";
import {
  clearDscDownloadKey,
  dscCustodyAction,
  revealDscSecret,
  searchEmployees,
} from "../../../services/companyProfileService";
import { DSC_TYPES, labelOf } from "../../../config/companyOptions";
import { EXPIRY_WARNING_DAYS, daysUntil, formatDate, formatDateTime } from "../../../utils/dscDisplay";

// One saved DSC on a signatory's card: details, secrets (shown only with
// dsc.secret.read and the user's password; every reveal is audited) and
// custody (issue to an employee -> they accept -> return -> HR accepts).

export function ExpiryBadge({ date }) {
  const days = daysUntil(date);
  if (days === null) return <StatusBadge value="no_date" label="No expiry date" tone="neutral" />;
  if (days < 0) return <StatusBadge value="expired" label="DSC expired" tone="danger" />;
  if (days <= EXPIRY_WARNING_DAYS) {
    return <StatusBadge value="expiring" label={days === 0 ? "Expires today" : `Expires in ${days} day${days === 1 ? "" : "s"}`} tone="warn" />;
  }
  return <StatusBadge value="valid" label="DSC valid" tone="ok" />;
}

const CUSTODY_LABELS = {
  in_box: { label: "In the DSC box", tone: "ok" },
  issue_pending: { label: "Issued, awaiting acceptance", tone: "warn" },
  with_employee: { label: "With employee", tone: "info" },
  return_pending: { label: "Returned, awaiting HR", tone: "warn" },
};

export function CustodyBadge({ custody }) {
  const status = custody?.status || "in_box";
  const { label, tone } = CUSTODY_LABELS[status] || CUSTODY_LABELS.in_box;
  return <StatusBadge value={status} label={label} tone={tone} />;
}

const LOG_LABELS = {
  issued: "Issued",
  issue_accepted: "Accepted by employee",
  issue_declined: "Declined by employee",
  issue_cancelled: "Issue cancelled",
  return_requested: "Returned by employee",
  return_accepted: "Return accepted by HR",
};

export function CustodyLog({ log = [] }) {
  if (!log.length) return null;
  return (
    <details className="text-xs text-slate-600">
      <summary className="inline-flex cursor-pointer items-center gap-1 font-medium text-slate-700">
        <History size={13} aria-hidden="true" /> Custody log ({log.length})
      </summary>
      <ol className="mt-2 space-y-1 border-l border-slate-200 pl-3">
        {[...log].reverse().map((entry, index) => (
          <li key={`${entry.at}-${index}`}>
            <span className="font-medium text-slate-800">{LOG_LABELS[entry.action] || entry.action}</span>
            {entry.from || entry.to ? ` · ${entry.from || "?"} → ${entry.to || "?"}` : ""}
            {entry.slotNo ? ` · slot ${entry.slotNo}` : ""}
            <span className="block text-slate-500">
              {formatDateTime(entry.at)}
              {entry.by?.name ? ` · by ${entry.by.name}` : ""}
              {entry.acceptedBy?.name && entry.acceptedBy.name !== entry.by?.name ? ` · accepted by ${entry.acceptedBy.name}` : ""}
            </span>
          </li>
        ))}
      </ol>
    </details>
  );
}

const SECRETS = [
  ["tokenPassword", "Token password", "hasTokenPassword"],
  ["ekycPin", "E-KYC PIN", "hasEkycPin"],
  ["downloadKey", "Download key", "hasDownloadKey"],
];

const REVEAL_SECONDS = 30;

function SecretRow({ companyId, dsc, field, label, canReveal, onChanged, onError }) {
  const [asking, setAsking] = useState(false);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [shown, setShown] = useState(null);
  const [error, setError] = useState("");
  const timer = useRef(null);

  useEffect(() => () => clearTimeout(timer.current), []);

  const reveal = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const value = await revealDscSecret(companyId, dsc._id, field, password);
      setShown(value);
      setAsking(false);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setShown(null), REVEAL_SECONDS * 1000);
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setPassword("");
      setBusy(false);
    }
  };

  const clearKey = async () => {
    if (!window.confirm("Clear the download key? Do this once the DSC has been downloaded onto the token. It can't be shown again.")) return;
    try {
      const result = await clearDscDownloadKey(companyId, dsc._id);
      setShown(null);
      onChanged(result.dsc);
    } catch (err) {
      onError(errMsg(err));
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(shown);
    } catch {
      onError("Couldn't copy. Select the text and copy it instead.");
    }
  };

  return (
    <li className="flex flex-wrap items-center gap-2 text-sm">
      <span className="w-32 shrink-0 text-xs text-slate-500">{label}</span>
      {shown !== null ? (
        <>
          <code className="rounded bg-amber-50 px-2 py-0.5 font-mono text-[13px] text-slate-900">{shown}</code>
          <button type="button" className="inline-flex items-center gap-1 text-xs text-indigo-700 hover:underline" onClick={copy}>
            <Copy size={12} aria-hidden="true" /> Copy
          </button>
          <button type="button" className="text-xs text-slate-500 hover:underline" onClick={() => setShown(null)}>
            Hide
          </button>
        </>
      ) : asking ? (
        <form className="flex flex-wrap items-center gap-2" onSubmit={reveal}>
          <label className="sr-only" htmlFor={`pw-${dsc._id}-${field}`}>
            Your HRMS password
          </label>
          <input
            id={`pw-${dsc._id}-${field}`}
            type="password"
            autoComplete="current-password"
            autoFocus
            className="h-8 w-48 text-sm"
            placeholder="Your HRMS password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
          <button type="submit" className="btn-primary h-8 px-3 text-xs" disabled={busy || !password}>
            {busy ? "Checking…" : "Show"}
          </button>
          <button type="button" className="text-xs text-slate-500 hover:underline" onClick={() => setAsking(false)}>
            Cancel
          </button>
        </form>
      ) : (
        <>
          <span className="font-mono text-slate-400">••••••••</span>
          {canReveal && (
            <button type="button" className="inline-flex items-center gap-1 text-xs font-medium text-indigo-700 hover:underline" onClick={() => setAsking(true)}>
              <Eye size={12} aria-hidden="true" /> Show
            </button>
          )}
        </>
      )}
      {field === "downloadKey" && (
        <button type="button" className="text-xs text-slate-500 hover:text-red-700 hover:underline" onClick={clearKey}>
          Clear after download
        </button>
      )}
      {error && (
        <span role="alert" className="basis-full text-xs text-red-700">
          {error}
        </span>
      )}
    </li>
  );
}

const employeeName = (employee) =>
  employee?.user?.name ||
  employee?.name ||
  [employee?.personal?.firstName, employee?.personal?.lastName].filter(Boolean).join(" ") ||
  employee?.employeeId ||
  "Employee";

function IssueForm({ companyId, dsc, onDone, onCancel }) {
  const [search, setSearch] = useState("");
  const [results, setResults] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (search.trim().length < 2) return undefined;
    let ignore = false;
    const handle = setTimeout(() => {
      searchEmployees(search.trim())
        .then((items) => !ignore && setResults(items))
        .catch((err) => !ignore && setError(errMsg(err)));
    }, 300);
    return () => {
      ignore = true;
      clearTimeout(handle);
    };
  }, [search]);

  const issue = async (employee) => {
    if (!window.confirm(`Issue the DSC in slot ${dsc.slotNo} to ${employeeName(employee)}? They must accept it in My DSCs.`)) return;
    setBusy(true);
    setError("");
    try {
      const result = await dscCustodyAction(companyId, dsc._id, "issue", { employeeId: employee._id });
      onDone(result.dsc, result.message);
    } catch (err) {
      setError(errMsg(err));
      setBusy(false);
    }
  };

  return (
    <div className="space-y-2 rounded-lg border border-slate-200 p-3">
      <label className="flex items-center gap-2 text-sm">
        <Search size={14} className="text-slate-400" aria-hidden="true" />
        <span className="sr-only">Find the employee</span>
        <input
          className="h-8 flex-1 text-sm"
          autoFocus
          placeholder="Employee name, email or ID"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
      </label>
      {search.trim().length >= 2 && (
        <ul className="max-h-48 overflow-auto text-sm">
          {results.length ? (
            results.map((employee) => (
              <li key={employee._id}>
                <button
                  type="button"
                  disabled={busy}
                  className="flex w-full items-center justify-between rounded px-2 py-1 text-left hover:bg-indigo-50 disabled:opacity-60"
                  onClick={() => issue(employee)}
                >
                  <span>{employeeName(employee)}</span>
                  <span className="font-mono text-xs text-slate-500">{employee.employeeId}</span>
                </button>
              </li>
            ))
          ) : (
            <li className="px-2 py-1 text-slate-500">No employees found.</li>
          )}
        </ul>
      )}
      {error && (
        <p role="alert" className="text-xs text-red-700">
          {error}
        </p>
      )}
      <button type="button" className="text-xs text-slate-500 hover:underline" onClick={onCancel}>
        Cancel
      </button>
    </div>
  );
}

// dsc: a saved DSC (with _id). portalLabel(key) -> label.
// onChanged(dsc, message?): the server's updated DSC.
export default function DscCard({ companyId, dsc, portalLabel, canReveal, secretsAvailable, locked, onChanged, onError }) {
  const [issuing, setIssuing] = useState(false);
  const [busy, setBusy] = useState(false);
  const status = dsc.custody?.status || "in_box";

  const act = async (action, question) => {
    if (!window.confirm(question)) return;
    setBusy(true);
    try {
      const result = await dscCustodyAction(companyId, dsc._id, action);
      onChanged(result.dsc, result.message);
    } catch (err) {
      onError(errMsg(err));
    } finally {
      setBusy(false);
    }
  };

  const secrets = SECRETS.filter(([, , flag]) => dsc[flag]);
  const person = dsc.custody?.holder?.name || dsc.custody?.pendingTo?.name;

  return (
    <div className="space-y-3 rounded-lg border border-slate-200 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <KeyRound size={15} className="text-indigo-600" aria-hidden="true" />
        <span className="text-sm font-semibold text-slate-900">Slot {dsc.slotNo || "—"}</span>
        <span className="text-xs text-slate-500">{labelOf(DSC_TYPES, dsc.type)}</span>
        <span className="flex-1" />
        <ExpiryBadge date={dsc.validTill} />
      </div>

      <dl className="grid grid-cols-3 gap-x-3 gap-y-1 text-sm">
        <div className="min-w-0">
          <dt className="text-xs text-slate-500">Certificate no.</dt>
          <dd className="truncate font-mono text-[13px]">{dsc.certificateNo || "—"}</dd>
        </div>
        <div>
          <dt className="text-xs text-slate-500">Issued on</dt>
          <dd>{formatDate(dsc.issuedOn)}</dd>
        </div>
        <div>
          <dt className="text-xs text-slate-500">Valid till</dt>
          <dd>{formatDate(dsc.validTill)}</dd>
        </div>
      </dl>

      <div>
        <p className="mb-1 text-xs text-slate-500">Registered on</p>
        {dsc.portals?.length ? (
          <ul className="flex flex-wrap gap-1.5">
            {dsc.portals.map((portal) => (
              <li key={portal} className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs text-slate-700">
                {portalLabel(portal)}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-slate-400">Not recorded</p>
        )}
      </div>

      {dsc._id && (secrets.length > 0 || dsc.downloadKeyClearedAt) && (
        <div>
          <p className="mb-1 text-xs text-slate-500">Secrets</p>
          <ul className="space-y-1">
            {secrets.map(([field, label]) => (
              <SecretRow
                key={field}
                companyId={companyId}
                dsc={dsc}
                field={field}
                label={label}
                canReveal={canReveal && secretsAvailable}
                onChanged={onChanged}
                onError={onError}
              />
            ))}
          </ul>
          {!dsc.hasDownloadKey && dsc.downloadKeyClearedAt && (
            <p className="mt-1 text-xs text-slate-500">Download key cleared on {formatDateTime(dsc.downloadKeyClearedAt)}.</p>
          )}
          {!canReveal && secrets.length > 0 && (
            <p className="mt-1 text-xs text-slate-500">Showing secrets needs the "Reveal DSC secrets" permission.</p>
          )}
        </div>
      )}

      {dsc._id ? (
        <div className="space-y-2 border-t border-slate-100 pt-2">
          <div className="flex flex-wrap items-center gap-2">
            <CustodyBadge custody={dsc.custody} />
            {person && <span className="text-sm text-slate-700">{person}</span>}
            <span className="flex-1" />
            {status === "in_box" && !issuing && (
              <button type="button" className="btn-secondary h-8 px-3 text-xs" disabled={busy || locked} onClick={() => setIssuing(true)}>
                Issue to employee
              </button>
            )}
            {status === "issue_pending" && (
              <button
                type="button"
                className="btn-secondary h-8 px-3 text-xs"
                disabled={busy || locked}
                onClick={() => act("cancel-issue", `Cancel issuing the DSC in slot ${dsc.slotNo}? It stays in the box.`)}
              >
                Cancel issue
              </button>
            )}
            {status === "return_pending" && (
              <button
                type="button"
                className="btn-primary h-8 px-3 text-xs"
                disabled={busy || locked}
                onClick={() => act("accept-return", `Is the DSC back in slot ${dsc.slotNo}? Accept the return.`)}
              >
                Accept return
              </button>
            )}
          </div>
          {locked && status !== "with_employee" && <p className="text-xs text-slate-500">Save or cancel your changes first.</p>}
          {issuing && (
            <IssueForm
              companyId={companyId}
              dsc={dsc}
              onCancel={() => setIssuing(false)}
              onDone={(next, message) => {
                setIssuing(false);
                onChanged(next, message);
              }}
            />
          )}
          <CustodyLog log={dsc.custodyLog} />
        </div>
      ) : (
        <p className="border-t border-slate-100 pt-2 text-xs text-amber-700">
          {dsc.legacy ? "Saved before DSCs had box slots: edit the signatory and enter the slot no." : "Not saved yet."}
        </p>
      )}
    </div>
  );
}
