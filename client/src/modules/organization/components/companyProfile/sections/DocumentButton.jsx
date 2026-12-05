import { useState } from "react";
import { ExternalLink } from "lucide-react";

import { fetchCompanyDocument } from "../../../services/companyProfileService";
import { errMsg } from "../../../../../api";

// Opens a stored company document in a new tab (fetched with the auth header).
export default function DocumentButton({ companyId, document, label = "View", onError, className = "" }) {
  const [opening, setOpening] = useState(false);

  if (!document?._id) return null;

  const open = async () => {
    // Open the tab synchronously so pop-up blockers allow it.
    const tab = window.open("", "_blank");
    try {
      setOpening(true);
      const file = await fetchCompanyDocument(companyId, document);
      const url = URL.createObjectURL(file);
      if (tab) tab.location.href = url;
      else window.location.assign(url);
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (error) {
      tab?.close();
      onError?.(errMsg(error));
    } finally {
      setOpening(false);
    }
  };

  return (
    <button
      type="button"
      onClick={open}
      disabled={opening}
      title={document.file?.originalName}
      className={`inline-flex items-center gap-1 text-sm font-medium text-indigo-700 hover:underline disabled:opacity-60 ${className}`}
    >
      <ExternalLink size={14} aria-hidden="true" />
      {opening ? "Opening…" : label}
    </button>
  );
}
