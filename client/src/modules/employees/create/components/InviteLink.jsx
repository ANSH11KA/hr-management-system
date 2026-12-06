import { useState } from "react";
import { Check, Copy } from "lucide-react";

import { inviteUrl } from "../employeeCreateService";

const formatExpiry = (value) =>
  value
    ? new Date(value).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })
    : "";

// The set-password link for a new employee. It is shown once: the server
// keeps only a hash, so a lost link is replaced, not shown again.
export default function InviteLink({ token, expiresAt }) {
  const [copied, setCopied] = useState(false);
  const url = inviteUrl(token);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <input
          readOnly
          value={url}
          aria-label="Set-password link"
          onFocus={(event) => event.target.select()}
          className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-800"
        />
        <button type="button" className="btn-primary" onClick={copy}>
          {copied ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}
          {copied ? "Copied" : "Copy link"}
        </button>
      </div>
      <p className="text-xs text-slate-500">
        Send it to the employee yourself (email or chat). It works once{expiresAt ? ` and expires ${formatExpiry(expiresAt)} IST` : ""}. It
        can't be shown again; make a new one from the Employees list if it's lost.
      </p>
    </div>
  );
}
