import { useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, X } from "lucide-react";

import { can } from "../../utils/access";

const DISMISS_KEY = "storageNoticeDismissed";

// A strip above every page for HR once file storage is 70% used (it can be
// hidden for this session); at 100% it stays.
export default function StorageNotice({ usage, user }) {
  const [dismissed, setDismissed] = useState(() => sessionStorage.getItem(DISMISS_KEY) === "1");
  if (!usage || usage.level === "ok" || (dismissed && usage.level !== "full")) return null;
  const full = usage.level === "full";
  return (
    <div
      role={full ? "alert" : "status"}
      className={`flex flex-none items-start gap-2 border-b px-4 py-2 text-sm ${full ? "border-red-200 bg-red-50 text-red-800" : "border-amber-200 bg-amber-50 text-amber-900"}`}
    >
      <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
      <p className="min-w-0 flex-1">
        {full ? "File storage is full: new uploads are refused." : `File storage is ${Math.round(usage.percent)}% used (${usage.text}).`}{" "}
        {can(user, "user.access.manage") ? (
          <Link to="/access/users" className="font-semibold underline">
            See file storage
          </Link>
        ) : (
          "Tell an administrator."
        )}
      </p>
      {!full && (
        <button
          type="button"
          className="rounded p-0.5 hover:bg-amber-100"
          aria-label="Hide this notice for now"
          onClick={() => {
            sessionStorage.setItem(DISMISS_KEY, "1");
            setDismissed(true);
          }}
        >
          <X size={16} />
        </button>
      )}
    </div>
  );
}
