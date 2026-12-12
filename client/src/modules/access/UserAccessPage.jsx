// User access: a user's roles, direct grants and denials, and every
// permission they have with where it comes from. Changes go through the
// server's safety rules (not on yourself, only what you hold, a reason for
// sensitive permissions, never the last role manager).
import { useCallback, useMemo, useState } from "react";
import { Ban, Lock, Plus, Search, ShieldAlert, Trash2, Undo2 } from "lucide-react";

import { useAuth } from "../../hooks/useAuth";
import { useApi } from "../payroll/useApi";
import { Badge, Card, Empty, Field, Loading, Notice } from "../payroll/payrollUi";
import { buttonClass, errorNotice, inputClass, tableClass } from "../payroll/payrollStyles";
import { accessApi } from "./accessApi";
import StorageUsageCard from "../../components/storage/StorageUsageCard";
import { useStorageUsage } from "../../components/storage/storageUsage";

const SOURCE_LABEL = (source, roleNames) => (source === "direct" ? "Direct grant" : `Role: ${roleNames[source.slice(5)] || source.slice(5)}`);

export default function UserAccessPage() {
  const { user: me } = useAuth();
  const held = useMemo(() => me?.permissions || [], [me]);
  const storageUsage = useStorageUsage(me);

  const [search, setSearch] = useState("");
  const [query, setQuery] = useState({ search: "", page: 1 });
  const loadUsers = useCallback(() => accessApi.users(query), [query]);
  const users = useApi(loadUsers);
  const loadCatalogue = useCallback(() => accessApi.catalogue(), []);
  const catalogue = useApi(loadCatalogue);
  const loadRoles = useCallback(() => accessApi.roles(), []);
  const roles = useApi(loadRoles);

  const [selectedId, setSelectedId] = useState(null);
  const loadAccess = useCallback(() => (selectedId ? accessApi.user(selectedId) : Promise.resolve(null)), [selectedId]);
  const access = useApi(loadAccess);

  const [pick, setPick] = useState({ action: "permission_granted", value: "" });
  const [reason, setReason] = useState("");
  const [onlyEffective, setOnlyEffective] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);

  const permissions = useMemo(() => (catalogue.data?.groups || []).flatMap((g) => g.permissions.map((p) => ({ ...p, group: g.label }))), [catalogue.data]);
  const byCode = useMemo(() => Object.fromEntries(permissions.map((p) => [p.code, p])), [permissions]);
  const roleList = useMemo(() => roles.data?.roles || [], [roles.data]);
  const roleNames = useMemo(() => Object.fromEntries(roleList.map((r) => [r.code, r.name])), [roleList]);

  const view = access.data;
  const isSelf = view && String(view.user._id) === String(me?._id || me?.id);

  const sensitiveFor = (action, value) => {
    if (!value) return false;
    if (action === "role_assigned" || action === "role_removed") return (roleList.find((r) => r._id === value || r.code === value)?.permissions || []).some((c) => byCode[c]?.sensitive);
    return Boolean(byCode[value]?.sensitive);
  };

  const apply = async (body) => {
    setBusy(true);
    setNotice(null);
    try {
      const out = await accessApi.change(selectedId, { ...body, reason });
      const gained = out.gained?.length ? ` Gained: ${out.gained.join(", ")}.` : "";
      const lost = out.lost?.length ? ` Lost: ${out.lost.join(", ")}.` : "";
      setNotice({ kind: "success", text: `${out.message}${gained}${lost}` });
      setReason("");
      setPick((p) => ({ ...p, value: "" }));
      access.reload();
      users.reload();
    } catch (error) {
      setNotice(errorNotice(error));
    } finally {
      setBusy(false);
    }
  };

  const choose = (id) => {
    setSelectedId(id);
    setNotice(null);
    setReason("");
    setPick({ action: "permission_granted", value: "" });
  };

  const pickNeedsReason = sensitiveFor(pick.action, pick.value);
  const rows = (view?.permissions || []).filter((p) => !onlyEffective || p.effective || p.denied);
  const assignable = roleList.filter((r) => r.isActive && !(view?.roles || []).some((x) => x.code === r.code));

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold text-slate-800">User access</h1>
        <p className="text-sm text-slate-500">Give users roles, or grant or deny single permissions. You can't change your own access, or give a permission you don't hold.</p>
      </div>
      <Notice notice={notice} onClose={() => setNotice(null)} />
      <StorageUsageCard usage={storageUsage} />

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
        <Card title="Users">
          <form
            className="flex gap-2 border-b border-slate-100 p-3"
            onSubmit={(e) => {
              e.preventDefault();
              setQuery({ search, page: 1 });
            }}
          >
            <input className={inputClass} placeholder="Name or email" value={search} onChange={(e) => setSearch(e.target.value)} />
            <button type="submit" className={buttonClass.secondary} aria-label="Search">
              <Search size={16} />
            </button>
          </form>
          {users.loading && !users.data ? (
            <Loading />
          ) : users.error ? (
            <div className="p-3">
              <Notice notice={errorNotice(users.error)} />
            </div>
          ) : (users.data?.items || []).length === 0 ? (
            <Empty title="No users found" />
          ) : (
            <>
              <ul className="divide-y divide-slate-100">
                {users.data.items.map((u) => (
                  <li key={u._id}>
                    <button type="button" onClick={() => choose(u._id)} className={`w-full px-4 py-2.5 text-left hover:bg-slate-50 ${selectedId === u._id ? "bg-indigo-50" : ""}`}>
                      <span className="flex flex-wrap items-center gap-2 text-sm font-semibold text-slate-800">
                        {u.name || u.email}
                        {!u.isActive && <Badge tone="bg-red-100 text-red-700">Inactive</Badge>}
                      </span>
                      <span className="block text-xs text-slate-500">{u.email}</span>
                      <span className="block text-xs text-slate-400">
                        {[u.accountType, ...u.roles.filter((r) => r !== u.accountType)].join(", ")}
                        {u.grants ? ` · ${u.grants} grant(s)` : ""}
                        {u.denials ? ` · ${u.denials} denial(s)` : ""}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
              {users.data.pages > 1 && (
                <div className="flex items-center justify-between border-t border-slate-100 p-3 text-xs text-slate-500">
                  <button type="button" className={buttonClass.small} disabled={query.page <= 1} onClick={() => setQuery({ ...query, page: query.page - 1 })}>
                    Previous
                  </button>
                  Page {users.data.page} of {users.data.pages}
                  <button type="button" className={buttonClass.small} disabled={query.page >= users.data.pages} onClick={() => setQuery({ ...query, page: query.page + 1 })}>
                    Next
                  </button>
                </div>
              )}
            </>
          )}
        </Card>

        {!selectedId ? (
          <Card>
            <Empty title="Choose a user" text="Pick a user to see and change their access." />
          </Card>
        ) : access.loading && !view ? (
          <Card>
            <Loading />
          </Card>
        ) : access.error ? (
          <Notice notice={errorNotice(access.error)} />
        ) : (
          view && (
            <div className="space-y-4">
              <Card title={view.user.name || view.user.email} subtitle={`${view.user.email} · account type ${view.user.accountType}${view.user.isActive ? "" : " · inactive"}`}>
                <div className="space-y-4 p-4">
                  {isSelf && <Notice notice={{ kind: "info", text: "This is you. Another user with access management has to change your access." }} />}

                  <div>
                    <h3 className="mb-2 text-sm font-semibold text-slate-700">Roles</h3>
                    <ul className="flex flex-wrap gap-2">
                      {view.roles.map((r) => (
                        <li key={r.code} className="inline-flex items-center gap-2 rounded-full border border-slate-200 px-3 py-1 text-sm">
                          {r.name}
                          {r.fixed && (
                            <span className="inline-flex items-center gap-1 text-xs text-slate-500" title="From the account type; deny single permissions instead">
                              <Lock size={12} /> account type
                            </span>
                          )}
                          {!r.isActive && <Badge tone="bg-red-100 text-red-700">Inactive</Badge>}
                          {!r.fixed && r.assigned && !isSelf && (
                            <button type="button" className="text-red-600" aria-label={`Remove role ${r.name}`} disabled={busy} onClick={() => apply({ action: "role_removed", roleId: r._id })}>
                              <Trash2 size={14} />
                            </button>
                          )}
                        </li>
                      ))}
                    </ul>
                  </div>

                  {!isSelf && (
                    <div className="space-y-3 rounded-xl border border-slate-200 p-3">
                      <h3 className="text-sm font-semibold text-slate-700">Change access</h3>
                      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
                        <Field label="Change">
                          <select className={inputClass} value={pick.action} onChange={(e) => setPick({ action: e.target.value, value: "" })}>
                            <option value="permission_granted">Grant a permission</option>
                            <option value="permission_denied">Deny a permission</option>
                            <option value="role_assigned">Give a role</option>
                          </select>
                        </Field>
                        <Field label={pick.action === "role_assigned" ? "Role" : "Permission"}>
                          <select className={inputClass} value={pick.value} onChange={(e) => setPick({ ...pick, value: e.target.value })}>
                            <option value="">Choose…</option>
                            {pick.action === "role_assigned"
                              ? assignable.map((r) => (
                                  <option key={r._id} value={r._id} disabled={r.permissions.some((c) => !held.includes(c))}>
                                    {r.name}
                                    {r.permissions.some((c) => !held.includes(c)) ? " (has permissions you don't hold)" : ""}
                                  </option>
                                ))
                              : permissions.map((p) => (
                                  <option key={p.code} value={p.code} disabled={pick.action === "permission_granted" && !held.includes(p.code)}>
                                    {p.group}: {p.name}
                                    {p.sensitive ? " (sensitive)" : ""}
                                    {pick.action === "permission_granted" && !held.includes(p.code) ? " (you don't hold it)" : ""}
                                  </option>
                                ))}
                          </select>
                        </Field>
                      </div>
                      {pick.value && pick.action !== "role_assigned" && <p className="text-xs text-slate-500">{byCode[pick.value]?.description}</p>}
                      <Field label={pickNeedsReason ? "Reason (required: sensitive)" : "Reason (optional)"} hint="Kept in the access audit. Sensitive changes are also sent to the other access managers.">
                        <input className={inputClass} value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} />
                      </Field>
                      <button
                        type="button"
                        className={buttonClass.primary}
                        disabled={busy || !pick.value || (pickNeedsReason && reason.trim().length < 5)}
                        onClick={() => apply(pick.action === "role_assigned" ? { action: "role_assigned", roleId: pick.value } : { action: pick.action, permission: pick.value })}
                      >
                        {pick.action === "permission_denied" ? <Ban size={16} /> : <Plus size={16} />}
                        {pick.action === "permission_granted" ? "Grant" : pick.action === "permission_denied" ? "Deny" : "Give role"}
                      </button>
                    </div>
                  )}
                </div>
              </Card>

              <Card
                title="Permissions"
                subtitle="Where each comes from. A denial wins over every role and grant."
                actions={
                  <label className="flex items-center gap-2 text-xs text-slate-600">
                    <input type="checkbox" checked={onlyEffective} onChange={(e) => setOnlyEffective(e.target.checked)} /> Only what they have or are denied
                  </label>
                }
              >
                {rows.length === 0 ? (
                  <Empty title="No permissions" />
                ) : (
                  <div className={tableClass.wrap}>
                    <table className={tableClass.table}>
                      <thead className={tableClass.head}>
                        <tr>
                          <th className={tableClass.th}>Permission</th>
                          <th className={tableClass.th}>From</th>
                          <th className={tableClass.th}>Has it</th>
                          <th className={tableClass.th}>
                            <span className="sr-only">Actions</span>
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {rows.map((p) => (
                          <tr key={p.code} className={tableClass.row}>
                            <td className={tableClass.td}>
                              <span className="flex items-center gap-1 font-medium text-slate-800">
                                {byCode[p.code]?.name || p.code}
                                {p.sensitive && <ShieldAlert size={13} className="text-amber-600" aria-label="Sensitive" />}
                              </span>
                              <span className="block font-mono text-[11px] text-slate-400">{p.code}</span>
                            </td>
                            <td className={tableClass.td}>
                              {p.sources.map((s) => SOURCE_LABEL(s, roleNames)).join(", ") || "-"}
                              {p.denied && <span className="block text-xs font-semibold text-red-600">Denied</span>}
                            </td>
                            <td className={tableClass.td}>{p.effective ? <Badge tone="bg-green-100 text-green-700">Yes</Badge> : <Badge tone="bg-red-100 text-red-700">No</Badge>}</td>
                            <td className={`${tableClass.td} whitespace-nowrap text-right`}>
                              {!isSelf && p.sources.includes("direct") && (
                                <button type="button" className={buttonClass.small} disabled={busy || (p.sensitive && reason.trim().length < 5)} title={p.sensitive ? "Type a reason above first" : ""} onClick={() => apply({ action: "grant_removed", permission: p.code })}>
                                  <Trash2 size={13} /> Remove grant
                                </button>
                              )}
                              {!isSelf && p.denied && (
                                <button type="button" className={buttonClass.small} disabled={busy || (p.sensitive && reason.trim().length < 5)} title={p.sensitive ? "Type a reason above first" : ""} onClick={() => apply({ action: "denial_removed", permission: p.code })}>
                                  <Undo2 size={13} /> Remove denial
                                </button>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </Card>
            </div>
          )
        )}
      </div>
    </div>
  );
}
