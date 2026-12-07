import { useEffect, useState } from "react";

import api, { errMsg } from "../../api";
import Alert from "../shared/Alert";

// An employee's exit clearance (server: employees/services/exitClearanceRules.js).
// Opens when notice starts. HR clears any item; the reporting manager
// clears the handover. The DSC item clears itself once every token is
// returned and accepted. The exit can be recorded only when all items are
// clear, unless HR gives a reason to skip.

const TONES = {
  Pending: "bg-amber-50 text-amber-800 ring-amber-200",
  Cleared: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  "Not applicable": "bg-slate-100 text-slate-600 ring-slate-200",
};

const CLEARANCE_TONES = {
  Open: "text-amber-700",
  Completed: "text-emerald-700",
  Cancelled: "text-slate-500",
};

const CUSTODY = {
  with_employee: "with the employee",
  return_pending: "returned, waiting for HR to accept",
  issue_pending: "being issued to them (cancel the issue)",
};

const fmt = (value) =>
  value
    ? new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Kolkata" }).format(new Date(value))
    : "";

export default function ExitClearance({ employeeId, reloadKey = 0, onChanged }) {
  const [data, setData] = useState(null);
  const [loadedKey, setLoadedKey] = useState(null);
  const [hidden, setHidden] = useState(false);
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);
  // Marking an item not applicable: { key, note }
  const [noting, setNoting] = useState(null);
  const key = `${employeeId}|${reloadKey}`;

  useEffect(() => {
    let ignore = false;
    api
      .get(`/employees/${employeeId}/clearance`)
      .then((response) => {
        if (!ignore) {
          setData(response.data);
          setHidden(false);
        }
      })
      .catch((error) => {
        if (ignore) return;
        // Not allowed to see it: show nothing.
        if (error.response?.status === 403) setHidden(true);
        else setMsg({ type: "error", text: errMsg(error) });
      })
      .finally(() => !ignore && setLoadedKey(key));
    return () => {
      ignore = true;
    };
  }, [employeeId, key]);

  if (hidden) return null;
  if (loadedKey !== key && !data) return <p className="text-sm text-slate-500">Loading exit clearance…</p>;
  if (!data) return <Alert msg={msg} />;

  const { clearance, canManage, canStart } = data;
  const open = clearance?.status === "Open";

  const act = async (request, success) => {
    if (busy) return;
    setBusy(true);
    setMsg(null);
    try {
      const response = await request();
      setData(response.data);
      setMsg({ type: "success", text: success });
      setNoting(null);
      onChanged?.();
    } catch (error) {
      setMsg({ type: "error", text: errMsg(error) });
    } finally {
      setBusy(false);
    }
  };

  const setItem = (item, status, note = "") =>
    act(() => api.patch(`/employees/${employeeId}/clearance/items/${item.key}`, { status, note }), `${item.label}: ${status.toLowerCase()}.`);

  const start = () => act(() => api.post(`/employees/${employeeId}/clearance`), "Exit clearance started.");

  return (
    <div className="space-y-3">
      <Alert msg={msg} />

      {!clearance && (
        <p className="text-sm text-slate-500">
          No exit clearance. It starts when the notice period starts{canStart ? ", or start it now for an exit without notice." : "."}
        </p>
      )}

      {clearance && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className={`font-semibold ${CLEARANCE_TONES[clearance.status] || ""}`}>
            {clearance.status === "Open" ? (clearance.complete ? "Complete: the exit can be recorded" : `Open · ${clearance.pending.length} pending`) : clearance.status}
          </span>
          <span className="text-xs text-slate-500">
            Started {fmt(clearance.startedAt)}
            {clearance.closedAt ? ` · closed ${fmt(clearance.closedAt)}` : ""}
          </span>
        </div>
      )}

      {clearance?.overrideReason && (
        <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">Exit recorded without full clearance: {clearance.overrideReason}</p>
      )}

      {clearance && (
        <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
          {clearance.items.map((item) => {
            const editable = open && !item.automatic && (canManage || item.key === "manager");
            return (
              <li key={item.key} className="space-y-2 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-800">
                      {item.label}
                      {item.automatic && <span className="ml-2 text-xs font-normal text-slate-500">(automatic)</span>}
                    </p>
                    {item.note && <p className="text-xs text-slate-500">{item.note}</p>}
                    {item.at && <p className="text-xs text-slate-400">{fmt(item.at)}</p>}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ring-1 ${TONES[item.status] || TONES.Pending}`}>{item.status}</span>
                    {editable && item.status === "Pending" && (
                      <>
                        <button type="button" className="btn-primary h-8 px-3 text-xs" disabled={busy} onClick={() => setItem(item, "Cleared")}>
                          Mark cleared
                        </button>
                        <button
                          type="button"
                          className="btn-secondary h-8 px-3 text-xs"
                          disabled={busy}
                          onClick={() => setNoting({ key: item.key, note: "" })}
                        >
                          Not applicable
                        </button>
                      </>
                    )}
                    {editable && item.status !== "Pending" && (
                      <button type="button" className="btn-secondary h-8 px-3 text-xs" disabled={busy} onClick={() => setItem(item, "Pending")}>
                        Reopen
                      </button>
                    )}
                  </div>
                </div>

                {item.automatic && item.heldDscs?.length > 0 && (
                  <ul className="list-disc space-y-0.5 pl-5 text-xs text-slate-600">
                    {item.heldDscs.map((dsc) => (
                      <li key={dsc._id}>
                        Slot {dsc.slotNo}
                        {dsc.certificateNo ? ` · ${dsc.certificateNo}` : ""}: {CUSTODY[dsc.custody?.status] || dsc.custody?.status}
                      </li>
                    ))}
                  </ul>
                )}

                {noting?.key === item.key && (
                  <form
                    className="flex flex-wrap items-end gap-2"
                    onSubmit={(event) => {
                      event.preventDefault();
                      setItem(item, "Not applicable", noting.note);
                    }}
                  >
                    <label className="min-w-[14rem] flex-1 text-xs font-medium text-slate-600">
                      Why it doesn&apos;t apply
                      <input
                        className="field-control mt-1 h-9 text-sm"
                        maxLength={500}
                        value={noting.note}
                        onChange={(event) => setNoting({ ...noting, note: event.target.value })}
                        autoFocus
                      />
                    </label>
                    <button type="submit" className="btn-primary h-9 px-3 text-xs" disabled={busy || noting.note.trim().length < 3}>
                      Save
                    </button>
                    <button type="button" className="btn-secondary h-9 px-3 text-xs" onClick={() => setNoting(null)}>
                      Cancel
                    </button>
                  </form>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {canStart && (
        <button type="button" className="btn-secondary h-9 px-3" disabled={busy} onClick={start}>
          Start exit clearance
        </button>
      )}
    </div>
  );
}
