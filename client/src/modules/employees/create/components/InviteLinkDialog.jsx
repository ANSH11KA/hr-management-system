import { useState } from "react";
import { X } from "lucide-react";

import { errMsg } from "../../../../api";
import { regenerateInvite } from "../employeeCreateService";
import InviteLink from "./InviteLink";

// Employees list: a new set-password link for someone who hasn't set a
// password yet. Making one stops the previous link working.
export default function InviteLinkDialog({ employee, onClose }) {
  const [invite, setInvite] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const name = [employee.personal?.firstName, employee.personal?.lastName].filter(Boolean).join(" ") || employee.user?.name || employee.employeeId;

  const make = async () => {
    setBusy(true);
    setError("");
    try {
      const result = await regenerateInvite(employee._id);
      setInvite(result.invite);
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4" role="dialog" aria-modal="true" aria-labelledby="invite-title">
      <div className="w-full max-w-xl space-y-4 rounded-2xl bg-white p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 id="invite-title" className="text-lg font-semibold text-slate-900">
              Set-password link
            </h2>
            <p className="text-sm text-slate-500">
              {name} hasn't set a password yet
              {employee.user?.inviteExpiresAt ? ` (current link expires ${new Date(employee.user.inviteExpiresAt).toLocaleDateString("en-IN")})` : ""}.
            </p>
          </div>
          <button type="button" onClick={onClose} className="rounded p-1 text-slate-500 hover:bg-slate-100" aria-label="Close">
            <X size={18} />
          </button>
        </div>

        {invite ? (
          <InviteLink token={invite.token} expiresAt={invite.expiresAt} />
        ) : (
          <p className="text-sm text-slate-700">Making a new link stops the previous one working.</p>
        )}
        {error && (
          <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">
            {error}
          </p>
        )}

        <div className="flex justify-end gap-2">
          <button type="button" className="btn-secondary" onClick={onClose}>
            Close
          </button>
          {!invite && (
            <button type="button" className="btn-primary" onClick={make} disabled={busy}>
              {busy ? "Making…" : "Make a new link"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
