import { HardDrive } from "lucide-react";

import { storageWhere } from "./storageUsage";

const barTone = { ok: "bg-emerald-500", warn: "bg-amber-500", full: "bg-red-600" };

// File storage used against the budget (FILE_STORAGE_BUDGET_MB), for HR.
export default function StorageUsageCard({ usage }) {
  if (!usage) return null;
  const level = usage.level || "ok";
  return (
    <section aria-labelledby="storage-usage-title" className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="storage-usage-title" className="flex items-center gap-2 text-sm font-semibold text-slate-800">
          <HardDrive size={16} aria-hidden="true" /> File storage
        </h2>
        <span className="text-sm text-slate-700">
          {usage.text} · {usage.files} file{usage.files === 1 ? "" : "s"}
        </span>
      </div>
      <div
        className="mt-3 h-2.5 w-full overflow-hidden rounded-full bg-slate-100"
        role="progressbar"
        aria-label="File storage used"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(usage.percent)}
      >
        <div className={`h-full rounded-full ${barTone[level]}`} style={{ width: `${Math.max(1, Math.min(100, usage.percent))}%` }} />
      </div>
      <p className="mt-2 text-xs text-slate-500">
        {storageWhere(usage.driver)} Photos, employee documents, policy PDFs, company documents and report and task attachments all count.
      </p>
      {level === "warn" && (
        <p className="mt-2 text-sm text-amber-800">
          {Math.round(usage.percent)}% used. New uploads stop at 100%: remove files that are no longer needed, or ask for the storage limit to be raised.
        </p>
      )}
      {level === "full" && (
        <p className="mt-2 text-sm font-medium text-red-700" role="alert">
          Storage is full: new uploads are refused. Remove files that are no longer needed, or ask for the storage limit to be raised.
        </p>
      )}
    </section>
  );
}
