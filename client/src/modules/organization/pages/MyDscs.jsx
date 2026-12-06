import { useEffect, useState } from "react";
import { KeyRound } from "lucide-react";

import Alert from "../../../components/shared/Alert";
import { errMsg } from "../../../api";
import { listMyDscs, myDscAction } from "../services/companyProfileService";
import { DSC_TYPES, labelOf } from "../config/companyOptions";
import { CustodyBadge, CustodyLog, ExpiryBadge } from "../components/companyProfile/sections/DscCard";
import { formatDate } from "../utils/dscDisplay";

// My DSCs: tokens HR issued to me (accept or decline), the ones I hold
// (return them), and returns waiting for HR. Secrets are never shown here.

const ACTIONS = {
  issue_pending: [
    ["accept", "Accept", "btn-primary", "Accept the DSC in slot {slot}? Accept only once you physically have it."],
    ["decline", "Decline", "btn-secondary", "Decline the DSC in slot {slot}? It goes back to the box."],
  ],
  with_employee: [["return", "Return to HR", "btn-secondary", "Return the DSC in slot {slot}? Put it back in its slot; HR will accept the return."]],
};

export default function MyDscs() {
  const [dscs, setDscs] = useState(null);
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState("");
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let ignore = false;
    listMyDscs()
      .then((list) => !ignore && setDscs(list))
      .catch((error) => {
        if (ignore) return;
        setMsg({ type: "error", text: errMsg(error) });
        setDscs([]);
      });
    return () => {
      ignore = true;
    };
  }, [version]);

  const act = async (dsc, action, question) => {
    if (!window.confirm(question.replace("{slot}", dsc.slotNo))) return;
    setBusy(dsc._id);
    try {
      const result = await myDscAction(dsc._id, action);
      setMsg({ type: "success", text: result.message });
      setVersion((n) => n + 1);
    } catch (error) {
      setMsg({ type: "error", text: errMsg(error) });
    } finally {
      setBusy("");
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="page-title">My DSCs</h1>
        <p className="text-sm text-slate-500">Digital signature certificates issued to you. Accept one once you have it, and return it to HR when you're done.</p>
      </div>

      <Alert msg={msg} />

      {dscs === null ? (
        <p className="card p-6 text-sm text-slate-500" role="status">
          Loading…
        </p>
      ) : dscs.length === 0 ? (
        <p className="card p-6 text-sm text-slate-500">No DSCs are issued to you.</p>
      ) : (
        <div className="grid gap-4 [grid-template-columns:repeat(auto-fill,minmax(320px,1fr))]">
          {dscs.map((dsc) => {
            const status = dsc.custody?.status;
            return (
              <article key={dsc._id} className="card space-y-3 p-4" aria-label={`DSC in slot ${dsc.slotNo}`}>
                <div className="flex items-start gap-2">
                  <KeyRound size={18} className="mt-0.5 text-indigo-600" aria-hidden="true" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold text-slate-900">{dsc.signatory?.name || "Signatory"}</p>
                    <p className="text-xs text-slate-500">
                      {dsc.company?.name} · slot {dsc.slotNo}
                    </p>
                  </div>
                  <CustodyBadge custody={dsc.custody} />
                </div>

                <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
                  <div>
                    <dt className="text-xs text-slate-500">Type</dt>
                    <dd>{labelOf(DSC_TYPES, dsc.type) || "—"}</dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="text-xs text-slate-500">Certificate no.</dt>
                    <dd className="truncate font-mono text-[13px]">{dsc.certificateNo || "—"}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Valid till</dt>
                    <dd>{formatDate(dsc.validTill)}</dd>
                  </div>
                  <div>{dsc.validTill && <ExpiryBadge date={dsc.validTill} />}</div>
                </dl>

                {status === "return_pending" && <p className="text-sm text-amber-700">Returned. Waiting for HR to accept it.</p>}

                {(ACTIONS[status] || []).length > 0 && (
                  <div className="flex flex-wrap gap-2 border-t border-slate-100 pt-3">
                    {ACTIONS[status].map(([action, label, style, question]) => (
                      <button
                        key={action}
                        type="button"
                        className={`${style} h-9 px-3 text-sm`}
                        disabled={busy === dsc._id}
                        onClick={() => act(dsc, action, question)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                )}

                <CustodyLog log={dsc.custodyLog} />
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
