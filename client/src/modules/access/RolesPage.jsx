// Roles: list, create, copy, edit permissions, deactivate. System roles
// (HR, Manager, Employee) are read-only here: copy one to customise it.
import { useCallback, useMemo, useState } from "react";
import { Copy, Lock, Plus, Save, ShieldCheck, Users } from "lucide-react";

import { useAuth } from "../../hooks/useAuth";
import { useApi } from "../payroll/useApi";
import { Badge, Card, Empty, Field, Loading, Notice } from "../payroll/payrollUi";
import { buttonClass, errorNotice, inputClass } from "../payroll/payrollStyles";
import { accessApi } from "./accessApi";
import PermissionPicker from "./PermissionPicker";

const blankDraft = { name: "", description: "", permissions: [] };

export default function RolesPage() {
  const { user } = useAuth();
  const held = useMemo(() => user?.permissions || [], [user]);
  const canManage = held.includes("role.manage");

  const loadRoles = useCallback(() => accessApi.roles(), []);
  const loadCatalogue = useCallback(() => accessApi.catalogue(), []);
  const roles = useApi(loadRoles);
  const catalogue = useApi(loadCatalogue);

  const [selected, setSelected] = useState(null); // role being viewed or edited
  const [mode, setMode] = useState("view"); // view | create | copy
  const [draft, setDraft] = useState(blankDraft);
  const [reason, setReason] = useState("");
  const [deactivating, setDeactivating] = useState(null); // { users }
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);

  const groups = useMemo(() => catalogue.data?.groups || [], [catalogue.data]);
  const sensitiveCodes = useMemo(() => groups.flatMap((g) => g.permissions.filter((p) => p.sensitive).map((p) => p.code)), [groups]);

  const open = (role) => {
    setSelected(role);
    setMode("view");
    setDraft({ name: role.name, description: role.description || "", permissions: [...role.permissions] });
    setReason("");
    setDeactivating(null);
    setNotice(null);
  };
  const startCreate = () => {
    setSelected(null);
    setMode("create");
    setDraft(blankDraft);
    setReason("");
    setNotice(null);
  };
  const startCopy = (role) => {
    setSelected(role);
    setMode("copy");
    setDraft({ name: `${role.name} (copy)`, description: role.description || "", permissions: [...role.permissions] });
    setReason("");
    setNotice(null);
  };

  const before = mode === "view" && selected ? selected.permissions : [];
  const touched = mode === "view" ? [...draft.permissions.filter((c) => !before.includes(c)), ...before.filter((c) => !draft.permissions.includes(c))] : draft.permissions;
  const needsReason = touched.some((c) => sensitiveCodes.includes(c));
  const readOnly = !canManage || (mode === "view" && selected?.isSystem);

  const run = async (work, success) => {
    setBusy(true);
    setNotice(null);
    try {
      const out = await work();
      setNotice({ kind: "success", text: out?.message || success });
      roles.reload();
      if (out?.role) open({ ...out.role, users: out.role.users ?? selected?.users ?? 0 });
      return out;
    } catch (error) {
      setNotice(errorNotice(error));
      return null;
    } finally {
      setBusy(false);
    }
  };

  const save = () => {
    if (mode === "create") return run(() => accessApi.createRole({ ...draft, reason }), "Role created.");
    if (mode === "copy") return run(() => accessApi.copyRole(selected._id, { name: draft.name, description: draft.description, reason }), "Role copied.");
    return run(() => accessApi.updateRole(selected._id, { ...draft, reason }), "Role updated.");
  };

  const askDeactivate = async () => {
    setNotice(null);
    try {
      setDeactivating(await accessApi.impact(selected._id));
    } catch (error) {
      setNotice(errorNotice(error));
    }
  };
  const deactivate = () => run(() => accessApi.deactivateRole(selected._id, { confirmUsers: deactivating.users, reason }), "Role deactivated.").then(() => setDeactivating(null));
  const activate = () => run(() => accessApi.activateRole(selected._id, { reason }), "Role reactivated.");

  if (roles.loading && !roles.data) return <Loading />;
  if (roles.error) return <Notice notice={errorNotice(roles.error)} />;

  const list = roles.data?.roles || [];

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-800">Roles</h1>
          <p className="text-sm text-slate-500">HR, Manager and Employee are system roles and can't be changed here. Copy one to make your own.</p>
        </div>
        {canManage && (
          <button type="button" className={buttonClass.primary} onClick={startCreate}>
            <Plus size={16} /> New role
          </button>
        )}
      </div>

      <Notice notice={notice} onClose={() => setNotice(null)} />

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
        <Card title="All roles">
          {list.length === 0 ? (
            <Empty title="No roles yet" text="Run init:permissions to create the system roles." />
          ) : (
            <ul className="divide-y divide-slate-100">
              {list.map((role) => (
                <li key={role._id}>
                  <button type="button" onClick={() => open(role)} className={`flex w-full items-start justify-between gap-3 px-4 py-3 text-left hover:bg-slate-50 ${selected?._id === role._id ? "bg-indigo-50" : ""}`}>
                    <span className="min-w-0">
                      <span className="flex flex-wrap items-center gap-2 font-semibold text-slate-800">
                        {role.name}
                        {role.isSystem && (
                          <Badge>
                            <Lock size={11} className="mr-1" /> System
                          </Badge>
                        )}
                        {!role.isActive && <Badge tone="bg-red-100 text-red-700">Inactive</Badge>}
                      </span>
                      <span className="block font-mono text-xs text-slate-400">{role.code}</span>
                    </span>
                    <span className="flex shrink-0 items-center gap-1 text-xs text-slate-500">
                      <Users size={13} /> {role.users}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Card>

        {mode === "view" && !selected ? (
          <Card>
            <Empty title="Choose a role" text="Pick a role to see its permissions, or create a new one." />
          </Card>
        ) : (
          <Card
            title={mode === "create" ? "New role" : mode === "copy" ? `Copy of ${selected.name}` : selected.name}
            subtitle={mode === "view" ? `${selected.users} active user(s) · ${selected.permissions.length} permission(s)` : "Only permissions you hold yourself can be ticked."}
            actions={
              mode === "view" &&
              canManage && (
                <>
                  <button type="button" className={buttonClass.small} onClick={() => startCopy(selected)}>
                    <Copy size={14} /> Copy
                  </button>
                  {!selected.isSystem &&
                    (selected.isActive ? (
                      <button type="button" className={buttonClass.small} onClick={askDeactivate} disabled={busy}>
                        Deactivate
                      </button>
                    ) : (
                      <button type="button" className={buttonClass.small} onClick={activate} disabled={busy}>
                        Reactivate
                      </button>
                    ))}
                </>
              )
            }
          >
            <div className="space-y-4 p-4">
              {mode === "view" && selected.isSystem && (
                <Notice notice={{ kind: "info", text: "This is a system role, managed by init:permissions. Copy it into a custom role to change it." }} />
              )}
              {deactivating && (
                <div className="space-y-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">
                  <p>
                    {deactivating.users} active user(s) hold this role and will lose its permissions (unless another role or a direct grant gives them).
                  </p>
                  <div className="flex gap-2">
                    <button type="button" className={buttonClass.danger} onClick={deactivate} disabled={busy}>
                      Deactivate for {deactivating.users} user(s)
                    </button>
                    <button type="button" className={buttonClass.secondary} onClick={() => setDeactivating(null)}>
                      Keep it
                    </button>
                  </div>
                </div>
              )}
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Name">
                  <input className={inputClass} value={draft.name} disabled={readOnly} maxLength={80} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
                </Field>
                <Field label="Description">
                  <input className={inputClass} value={draft.description} disabled={readOnly} maxLength={500} onChange={(e) => setDraft({ ...draft, description: e.target.value })} />
                </Field>
              </div>
              {catalogue.loading && !catalogue.data ? (
                <Loading text="Loading permissions..." />
              ) : (
                <PermissionPicker key={`${mode}-${selected?._id || "new"}`} groups={groups} selected={draft.permissions} readOnly={readOnly || mode === "copy"} held={held} onChange={(permissions) => setDraft({ ...draft, permissions })} />
              )}
              {!readOnly && (needsReason || (selected && !selected.isActive)) && (
                <Field label="Reason" hint="Required when sensitive permissions (payroll, salary, DSC secrets, approvals) are added or removed. Kept in the audit.">
                  <input className={inputClass} value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} />
                </Field>
              )}
              {!readOnly && (
                <div className="flex gap-2">
                  <button type="button" className={buttonClass.primary} onClick={save} disabled={busy}>
                    {mode === "view" ? <Save size={16} /> : <ShieldCheck size={16} />}
                    {mode === "create" ? "Create role" : mode === "copy" ? "Create copy" : "Save changes"}
                  </button>
                  {mode !== "view" && (
                    <button type="button" className={buttonClass.secondary} onClick={() => (selected ? open(selected) : setMode("view"))}>
                      Cancel
                    </button>
                  )}
                </div>
              )}
            </div>
          </Card>
        )}
      </div>
    </div>
  );
}
