import { CircleAlert, RefreshCw } from "lucide-react";

export function ErrorState({ message, onRetry }) {
  return (
    <div className="flex min-h-[300px] flex-col items-center justify-center rounded-xl border border-rose-200 bg-white p-8 text-center">
      <CircleAlert size={28} className="text-rose-600" />
      <h2 className="mt-3 text-lg font-bold text-slate-900">Unable to load dashboard</h2>
      <p className="mt-1 max-w-md text-sm text-slate-500">{message || "Something went wrong while fetching dashboard data."}</p>
      <button type="button" onClick={onRetry} className="mt-4 inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700">
        <RefreshCw size={15} /> Try again
      </button>
    </div>
  );
}