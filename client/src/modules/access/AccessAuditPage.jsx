// Access audit: every role change and user access change, with who, when,
// before and after. Read-only (entries can't be edited or deleted).
import { useCallback, useMemo, useState } from "react";
import { Download, ShieldAlert } from "lucide-react";

import { useApi } from "../payroll/useApi";
import { Badge, Card, Empty, Field, Loading, Notice } from "../payroll/payrollUi";
import { buttonClass, errorNotice, inputClass, tableClass } from "../payroll/payrollStyles";
import { accessApi, downloadAuditCsv } from "./accessApi";

const ACTIONS = {
  created: "Role created",
  updated: "Role changed",
  activated: "Role reactivated",
  deactivated: "Role deactivated",
  role_assigned: "Role given",
  role_removed: "Role removed",
  permission_granted: "Permission granted",
  grant_removed: "Grant removed",
  permission_denied: "Permission denied",
  denial_removed: "Denial removed",
};
const EMPTY = { kind: "", from: "", to: "", role: "", permission: "", action: "", sensitive: "" };

const when = (value) => new Date(value).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" });
const clean = (filters) => Object.fromEntries(Object.entries(filters).filter(([, v]) => v !== "" && v != null));

function Codes({ list, tone }) {
  if (!list?.length) return null;
  return (
    <span className="flex flex-wrap gap-1">
      {list.map((code) => (
        <span key={code} className={`rounded px-1.5 py-0.5 font-mono text-[11px] ${tone}`}>
          {code}
        </span>
      ))}
    </span>
  );
}

export default function AccessAuditPage() {
  const [draft, setDraft] = useState(EMPTY);
  const [query, setQuery] = useState({ ...EMPTY, page: 1 });
  const [open, setOpen] = useState(null);
  const [notice, setNotice] = useState(null);

  const loadAudit = useCallback(() => accessApi.audit(clean(query)), [query]);
  const audit = useApi(loadAudit);
  const loadCatalogue = useCallback(() => accessApi.catalogue(), []);
  const catalogue = useApi(loadCatalogue);
  const permissions = useMemo(() => (catalogue.data?.groups || []).flatMap((g) => g.permissions), [catalogue.data]);

  const set = (key) => (e) => setDraft({ ...draft, [key]: e.target.value });
  const apply = (e) => {
    e.preventDefault();
    setQuery({ ...draft, page: 1 });
  };
  const download = async () => {
    setNotice(null);
    try {
      await downloadAuditCsv(clean({ ...query, page: undefined }));
    } catch (error) {
      setNotice(errorNotice(error));
    }
  };

  const items = audit.data?.items || [];

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-800">Access audit</h1>
          <p className="text-sm text-slate-500">Every change to roles and to users' access. Entries can't be edited or deleted.</p>
        </div>
        <button type="button" className={buttonClass.secondary} onClick={download}>
          <Download size={16} /> CSV
        </button>
      </div>
      <Notice notice={notice} onClose={() => setNotice(null)} />

      <Card>
        <form onSubmit={apply} className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Kind">
            <select className={inputClass} value={draft.kind} onChange={set("kind")}>
              <option value="">Roles and users</option>
              <option value="role">Role changes</option>
              <option value="access">User access changes</option>
            </select>
          </Field>
          <Field label="From">
            <input type="date" className={inputClass} value={draft.from} onChange={set("from")} />
          </Field>
          <Field label="To">
            <input type="date" className={inputClass} value={draft.to} onChange={set("to")} />
          </Field>
          <Field label="Action">
            <select className={inputClass} value={draft.action} onChange={set("action")}>
              <option value="">Any</option>
              {Object.entries(ACTIONS).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Role code">
            <input className={inputClass} value={draft.role} placeholder="e.g. auditor" onChange={set("role")} />
          </Field>
          <Field label="Permission">
            <select className={inputClass} value={draft.permission} onChange={set("permission")}>
              <option value="">Any</option>
              {permissions.map((p) => (
                <option key={p.code} value={p.code}>
                  {p.code}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Sensitive only">
            <select className={inputClass} value={draft.sensitive} onChange={set("sensitive")}>
              <option value="">No</option>
              <option value="true">Yes</option>
            </select>
          </Field>
          <div className="flex items-end gap-2">
            <button type="submit" className={buttonClass.primary}>
              Filter
            </button>
            <button
              type="button"
              className={buttonClass.secondary}
              onClick={() => {
                setDraft(EMPTY);
                setQuery({ ...EMPTY, page: 1 });
              }}
            >
              Clear
            </button>
          </div>
        </form>
      </Card>

      <Card title="Changes" subtitle={audit.data ? `${audit.data.total} entr${audit.data.total === 1 ? "y" : "ies"}` : ""}>
        {audit.loading && !audit.data ? (
          <Loading />
        ) : audit.error ? (
          <div className="p-3">
            <Notice notice={errorNotice(audit.error)} />
          </div>
        ) : items.length === 0 ? (
          <Empty title="No changes match" text="Try fewer filters." />
        ) : (
          <div className={tableClass.wrap}>
            <table className={tableClass.table}>
              <thead className={tableClass.head}>
                <tr>
                  <th className={tableClass.th}>When</th>
                  <th className={tableClass.th}>Change</th>
                  <th className={tableClass.th}>By</th>
                  <th className={tableClass.th}>Role or user</th>
                  <th className={tableClass.th}>Added / removed</th>
                  <th className={tableClass.th}>Reason</th>
                </tr>
              </thead>
              <tbody>
                {items.map((row) => (
                  <tr key={`${row.kind}-${row._id}`} className={`${tableClass.row} cursor-pointer hover:bg-slate-50`} onClick={() => setOpen(open === row._id ? null : row._id)}>
                    <td className={`${tableClass.td} whitespace-nowrap`}>{when(row.at)}</td>
                    <td className={tableClass.td}>
                      <span className="flex flex-wrap items-center gap-1">
                        {ACTIONS[row.action] || row.action}
                        {row.sensitive && (
                          <Badge tone="bg-amber-100 text-amber-800">
                            <ShieldAlert size={11} className="mr-1" /> Sensitive
                          </Badge>
                        )}
                      </span>
                      {row.copiedFrom && <span className="block text-xs text-slate-500">Copied from {row.copiedFrom}</span>}
                      {row.permission && <span className="block font-mono text-[11px] text-slate-500">{row.permission}</span>}
                      {row.kind === "access" && row.role && <span className="block text-xs text-slate-500">Role {row.role}</span>}
                    </td>
                    <td className={tableClass.td}>
                      {row.actor.label}
                      {row.actor.email && <span className="block text-xs text-slate-400">{row.actor.email}</span>}
                    </td>
                    <td className={tableClass.td}>{row.target}</td>
                    <td className={tableClass.td}>
                      <Codes list={row.added} tone="bg-green-50 text-green-700" />
                      <Codes list={row.removed} tone="mt-1 bg-red-50 text-red-700 line-through" />
                      {open === row._id && (
                        <pre className="mt-2 max-w-md overflow-x-auto rounded-lg bg-slate-50 p-2 text-[11px] text-slate-600">{JSON.stringify({ before: row.before, after: row.after }, null, 2)}</pre>
                      )}
                    </td>
                    <td className={tableClass.td}>{row.reason || <span className="text-slate-400">-</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {audit.data?.pages > 1 && (
          <div className="flex items-center justify-between border-t border-slate-100 p-3 text-xs text-slate-500">
            <button type="button" className={buttonClass.small} disabled={query.page <= 1} onClick={() => setQuery({ ...query, page: query.page - 1 })}>
              Previous
            </button>
            Page {audit.data.page} of {audit.data.pages}
            <button type="button" className={buttonClass.small} disabled={query.page >= audit.data.pages} onClick={() => setQuery({ ...query, page: query.page + 1 })}>
              Next
            </button>
          </div>
        )}
      </Card>
    </div>
  );
}
