import { useCallback, useEffect, useRef, useState } from "react";
import { X } from "lucide-react";

import ChipFilter from "../../../../components/form/ChipFilter";
import DataTable from "../../../../components/form/DataTable";
import { errMsg } from "../../../../api";
import { getAuditLog } from "../../services/companyProfileService";

// Company Profile audit log (spec §6): entity, field, old, new, user, time.

const ENTITY_LABELS = {
  company: "Company",
  address: "Address",
  tan: "TAN",
  registration: "Registration",
  bank_account: "Bank account",
  portal: "Portal",
  portal_section: "Portal credentials",
  signatory: "Signatory",
  document: "Document",
};

const ACTION_LABELS = {
  create: "Added",
  update: "Changed",
  delete: "Removed",
  view: "Viewed",
  submit: "Submitted",
  approve: "Approved",
  reject: "Rejected",
  verify: "Verified",
  withdraw: "Withdrew",
};

const FILTERS = [
  { value: "all", label: "All" },
  { value: "changes", label: "Changes" },
  { value: "approvals", label: "Approvals" },
  { value: "views", label: "Views" },
];

const matches = (filter, entry) => {
  if (filter === "views") return entry.action === "view";
  if (filter === "approvals") return ["submit", "approve", "reject", "verify"].includes(entry.action);
  if (filter === "changes") return ["create", "update", "delete"].includes(entry.action);
  return true;
};

const formatTime = (value) =>
  new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" }).format(
    new Date(value)
  );

// camelCase field names to words.
const fieldLabel = (field) =>
  field ? field.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/^./, (c) => c.toUpperCase()) : "—";

const Value = ({ children }) =>
  children ? <span className="block max-w-[260px] whitespace-normal break-words">{children}</span> : <span className="text-slate-400">—</span>;

const columns = [
  { key: "at", header: "When", render: (entry) => <span className="whitespace-nowrap">{formatTime(entry.at)}</span> },
  { key: "user", header: "User", render: (entry) => entry.user?.name || "System" },
  {
    key: "entity",
    header: "Record",
    render: (entry) => (
      <span className="block max-w-[220px] whitespace-normal">
        <span className="font-medium text-slate-800">{ENTITY_LABELS[entry.entity] || entry.entity}</span>
        {entry.entityLabel && <span className="block text-xs text-slate-500">{entry.entityLabel}</span>}
      </span>
    ),
  },
  { key: "action", header: "Action", render: (entry) => ACTION_LABELS[entry.action] || entry.action },
  { key: "field", header: "Field", render: (entry) => fieldLabel(entry.field) },
  { key: "oldValue", header: "Old", mono: true, render: (entry) => <Value>{entry.oldValue}</Value> },
  { key: "newValue", header: "New", mono: true, render: (entry) => <Value>{entry.newValue}</Value> },
];

export default function AuditLogDialog({ companyId, onClose }) {
  const dialogRef = useRef(null);
  const [entries, setEntries] = useState([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState("all");

  useEffect(() => {
    const dialog = dialogRef.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);

  // State starts as "loading", so the first fetch only sets state when it resolves.
  const fetchPage = useCallback(
    (before) =>
      getAuditLog(companyId, { before })
        .then((data) => {
          setEntries((current) => (before ? [...current, ...data.entries] : data.entries));
          setHasMore(data.hasMore);
        })
        .catch((loadError) => setError(errMsg(loadError)))
        .finally(() => setLoading(false)),
    [companyId]
  );

  useEffect(() => {
    fetchPage();
  }, [fetchPage]);

  const loadOlder = () => {
    setLoading(true);
    setError("");
    fetchPage(entries[entries.length - 1]?._id);
  };

  const visible = entries.filter((entry) => matches(filter, entry));

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="audit-log-title"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      className="m-auto w-[calc(100%-32px)] max-w-5xl rounded-xl border border-slate-200 bg-white p-0 shadow-xl backdrop:bg-slate-900/40"
    >
      <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
        <h2 id="audit-log-title" className="text-lg font-semibold text-slate-900">
          Audit log
        </h2>
        <button type="button" onClick={onClose} aria-label="Close" className="rounded p-1.5 text-slate-500 hover:bg-slate-100">
          <X size={18} aria-hidden="true" />
        </button>
      </div>

      <div className="space-y-4 px-6 py-5">
        <ChipFilter label="Show" options={FILTERS} value={filter} onChange={setFilter} />

        {error && (
          <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
            {error}
          </p>
        )}

        <div className="max-h-[60vh] overflow-y-auto rounded-lg border border-slate-200">
          <DataTable
            caption="Company profile audit log"
            columns={columns}
            rows={visible}
            loading={loading && entries.length === 0}
            emptyMessage={entries.length ? "No entries match this filter." : "Nothing has been recorded yet."}
          />
        </div>

        {hasMore && (
          <div className="text-center">
            <button
              type="button"
              className="btn-secondary h-10"
              disabled={loading}
              onClick={loadOlder}
            >
              {loading ? "Loading…" : "Load older entries"}
            </button>
          </div>
        )}
      </div>
    </dialog>
  );
}
