import StatusBadge from "../shared/StatusBadge";
import { fmtDate } from "./utils";
import { Avatar } from "./Avatar";

export const leaveRow = (showName) => leave => (
  <>
    <div className="flex min-w-0 items-center gap-3">
      {showName && <Avatar name={leave.employee?.user?.name} />}
      <div className="min-w-0">
        {showName && <p className="truncate text-sm font-semibold text-slate-800">{leave.employee?.user?.name || "Employee"}</p>}
        <p className={`${showName ? "mt-0.5 text-xs text-slate-500" : "text-sm font-semibold text-slate-800"}`}>
          {leave.leaveType || "Leave"} · {fmtDate(leave.startDate)}{leave.endDate && ` – ${fmtDate(leave.endDate)}`}
        </p>
      </div>
    </div>
    <StatusBadge value={leave.status} />
  </>
);

export const reportRow = (showName) => r => (
  <>
    <div className="flex min-w-0 items-center gap-3">
      {showName && <Avatar name={r.employee?.user?.name} />}
      <div className="min-w-0">
        <p className="truncate text-sm font-semibold text-slate-800">{showName ? r.employee?.user?.name || "Employee" : "Daily Activity Report"}</p>
        <p className="mt-0.5 text-xs text-slate-500">{fmtDate(r.reportDate)}</p>
      </div>
    </div>
    <StatusBadge value={r.overallStatus || "Submitted"} />
  </>
);