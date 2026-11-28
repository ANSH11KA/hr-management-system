import { Avatar } from "./Avatar";

export function ProfileChip({ user }) {
  const designation = user?.designation || user?.employee?.designation || "Designation not set";
  return (
    <div className="inline-flex items-center gap-3 rounded-xl border border-slate-200 bg-white py-2 pl-2 pr-4 shadow-sm">
      <Avatar name={user?.name} />
      <div className="leading-tight">
        <p className="text-sm font-bold text-slate-900">{user?.name || "User"}</p>
        <p className="text-xs text-slate-500">{designation}</p>
      </div>
      <span className="rounded-full bg-indigo-50 px-2.5 py-1 text-[11px] font-semibold capitalize text-indigo-700">{user?.role || "employee"}</span>
    </div>
  );
}