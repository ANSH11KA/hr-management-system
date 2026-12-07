import { useEffect, useState } from "react";
import { X, Loader2, CircleAlert, Users } from "lucide-react";

import { getEmployeeName } from "../taskUtils";

const labelClass = "mb-1.5 block text-sm font-semibold text-slate-700";

export default function HelpRequestModal({
  task,
  submitting,
  loadTeamMembers,
  onClose,
  onSubmit,
}) {
  const [members, setMembers] = useState([]);
  const [loadingMembers, setLoadingMembers] = useState(true);
  const [helperId, setHelperId] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const selected = members.find((m) => m._id === helperId) || null;

  useEffect(() => {
    let active = true;

    (async () => {
      const result = await loadTeamMembers();
      if (!active) return;

      setMembers(result.members);
      if (result.error) setError(result.error);
      setLoadingMembers(false);
    })();

    return () => {
      active = false;
    };
  }, [loadTeamMembers]);

  const handleSubmit = async (e) => {
    e.preventDefault();

    if (!helperId) return setError("Please select who should help.");
    if (reason.trim().length < 10)
      return setError("Please explain why you need help (at least 10 characters).");

    setError("");

    const message = await onSubmit({
      taskId: task._id,
      helperId,
      reason: reason.trim(),
    });

    if (message) {
      setError(message);
    } else {
      onClose();
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-950/50 p-4 backdrop-blur-sm">
      <div className="my-auto w-full max-w-lg overflow-hidden rounded-2xl bg-white shadow-2xl">
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 p-5">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <div className="rounded-xl bg-blue-100 p-2 text-blue-700">
                <Users size={18} />
              </div>
              <h2 className="text-lg font-bold text-slate-800">
                Request Team Help
              </h2>
            </div>
            <p className="mt-2 break-words text-sm text-slate-500">
              {task.title}
            </p>
          </div>

          <button
            onClick={onClose}
            className="rounded-lg p-2 text-slate-400 hover:bg-slate-100"
          >
            <X size={20} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-5">
          <div className="rounded-xl border border-blue-100 bg-blue-50 px-4 py-3 text-xs text-blue-700">
            <p className="font-semibold">How it works</p>
            <p className="mt-1">
              1. You send the request with a reason. 2. The person accepts or
              declines. 3. If they report to a different manager (or your
              company always asks for a review), their manager approves
              first. 4. They report progress until the help is completed.
            </p>
          </div>

          {error && (
            <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
              <CircleAlert size={18} className="mt-0.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div>
            <label className={labelClass}>Who can help? *</label>
            <select
              value={helperId}
              onChange={(e) => setHelperId(e.target.value)}
              disabled={loadingMembers}
              className="w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm outline-none focus:border-blue-500"
            >
              <option value="">
                {loadingMembers ? "Loading people..." : "Select a person"}
              </option>

              {[
                { label: "My team", list: members.filter((m) => m.sameTeam) },
                { label: "Other teams", list: members.filter((m) => !m.sameTeam) },
              ]
                .filter((group) => group.list.length)
                .map((group) => (
                  <optgroup key={group.label} label={group.label}>
                    {group.list.map((member) => (
                      <option key={member._id} value={member._id}>
                        {getEmployeeName(member)}
                        {member.employeeId ? ` (${member.employeeId})` : ""}
                        {member.needsReview ? " · needs manager review" : ""}
                      </option>
                    ))}
                  </optgroup>
                ))}
            </select>

            {selected && (
              <p className={`mt-1 text-xs ${selected.needsReview ? "text-blue-700" : "text-emerald-700"}`}>
                {selected.needsReview
                  ? "Their manager (or HR) will review this request after they accept."
                  : "No review needed: they can start as soon as they accept."}
              </p>
            )}

            {!loadingMembers && members.length === 0 && (
              <p className="mt-1 text-xs text-amber-600">
                Nobody is available.
              </p>
            )}
          </div>

          <div>
            <label className={labelClass}>
              Why do you need this person's help? *
            </label>
            <textarea
              rows={4}
              maxLength={500}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. The reporting module needs database expertise that Rahul has..."
              className="w-full resize-none rounded-xl border border-slate-200 px-4 py-3 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
            />
            <p className="mt-1 text-right text-xs text-slate-400">
              {reason.length}/500
            </p>
          </div>

          <div className="flex flex-col-reverse gap-3 border-t border-slate-100 pt-4 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-200 px-5 py-2.5 text-sm font-semibold text-slate-600 hover:bg-slate-50"
            >
              Cancel
            </button>

            <button
              type="submit"
              disabled={submitting || loadingMembers}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
            >
              {submitting && <Loader2 size={16} className="animate-spin" />}
              Send request
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
