// Shared classes and helpers for the payroll pages.

export const inputClass =
  "w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 disabled:bg-slate-100";

export const buttonClass = {
  primary: "inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50",
  secondary: "inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50",
  danger: "inline-flex items-center justify-center gap-2 rounded-xl border border-red-200 bg-white px-4 py-2 text-sm font-semibold text-red-700 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50",
  small: "inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50",
};

// Turns an axios error into a notice, keeping the server's field messages.
export const errorNotice = (error, fallback = "Something went wrong.") => ({
  kind: "error",
  text: error?.response?.data?.message || error?.message || fallback,
  fields: error?.response?.data?.fields || null,
});

export const tableClass = {
  wrap: "overflow-x-auto",
  table: "w-full text-left text-sm",
  head: "bg-slate-50 text-xs uppercase tracking-wide text-slate-500",
  th: "px-4 py-2.5 font-semibold",
  td: "px-4 py-2.5 align-top",
  row: "border-t border-slate-100",
};
