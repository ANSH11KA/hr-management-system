import { useEffect, useState } from "react";

import api, { errMsg } from "../../api";
import Alert from "../shared/Alert";

const TYPE_LABELS = {
  MONTHLY_CREDIT: "Monthly credit",
  COMP_OFF_CREDIT: "Comp-off earned",
  PAID_LEAVE: "Leave (paid)",
  UNPAID_LEAVE: "Leave (loss of pay)",
  REVERSAL: "Reversal",
  ADJUSTMENT: "HR adjustment",
  OPENING: "Opening balance",
};

const fmtDateTime = (value) =>
  new Date(value).toLocaleString("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" });

const fmtDay = (value) => {
  if (!value) return "";
  const [y, m, d] = value.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-IN", { day: "2-digit", month: "short", timeZone: "UTC" });
};

const change = (entry) => {
  if (entry.direction === "INFO") return <span className="text-slate-500">{entry.days} LOP</span>;
  const sign = entry.balanceChange > 0 ? "+" : "";
  return <span className={entry.balanceChange < 0 ? "text-rose-700" : "text-emerald-700"}>{`${sign}${entry.balanceChange}`}</span>;
};

// Ledger entries, newest first.
export function LedgerTable({ entries }) {
  if (!entries.length) return <p className="py-6 text-center text-sm text-slate-500">No ledger entries yet.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[640px] text-left text-sm">
        <thead>
          <tr className="border-b border-slate-200 text-xs uppercase tracking-wider text-slate-500">
            <th className="py-2 pr-3 font-semibold">When</th>
            <th className="py-2 pr-3 font-semibold">Type</th>
            <th className="py-2 pr-3 font-semibold">Entry</th>
            <th className="py-2 pr-3 text-right font-semibold">Change</th>
            <th className="py-2 pr-3 text-right font-semibold">Balance</th>
            <th className="py-2 font-semibold">Details</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {entries.map((entry) => (
            <tr key={entry._id}>
              <td className="whitespace-nowrap py-2 pr-3 text-slate-600">{fmtDateTime(entry.createdAt)}</td>
              <td className="py-2 pr-3 font-semibold text-slate-800">{entry.leaveType}</td>
              <td className="py-2 pr-3 text-slate-700">{TYPE_LABELS[entry.type] || entry.type}</td>
              <td className="py-2 pr-3 text-right font-semibold">{change(entry)}</td>
              <td className="py-2 pr-3 text-right text-slate-700">{entry.direction === "INFO" ? "" : entry.balanceAfter}</td>
              <td className="py-2 text-xs text-slate-500">
                {entry.leaveRequest && (
                  <span className="mr-1 font-medium text-slate-600">
                    {fmtDay(entry.leaveRequest.startDate)}
                    {entry.leaveRequest.endDate !== entry.leaveRequest.startDate ? `–${fmtDay(entry.leaveRequest.endDate)}` : ""}.
                  </span>
                )}
                {entry.description}
                {entry.createdBy?.name ? ` (${entry.createdBy.name})` : ""}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// Balances as small cards.
export function BalanceChips({ balances }) {
  return (
    <div className="flex flex-wrap gap-2">
      {balances.map((item) => (
        <span key={item.code} className="rounded-lg bg-slate-100 px-3 py-1.5 text-sm">
          <span className="text-slate-500">{item.name}:</span>{" "}
          <strong className={item.balance < 0 ? "text-rose-700" : "text-slate-900"}>{item.balance}</strong>
        </span>
      ))}
    </div>
  );
}

// One employee's balances and ledger (GET /leave-balances/:id/ledger).
export function EmployeeLedger({ employeeId, reloadKey = 0 }) {
  const [state, setState] = useState({ id: null, data: null, error: "" });

  useEffect(() => {
    let ignore = false;
    const key = `${employeeId}|${reloadKey}`;
    api
      .get(`/leave-balances/${employeeId}/ledger`)
      .then(({ data }) => !ignore && setState({ id: key, data, error: "" }))
      .catch((error) => !ignore && setState({ id: key, data: null, error: errMsg(error) }));
    return () => {
      ignore = true;
    };
  }, [employeeId, reloadKey]);

  if (state.id !== `${employeeId}|${reloadKey}`) return <p className="py-4 text-sm text-slate-500">Loading…</p>;
  if (state.error) return <Alert msg={{ type: "error", text: state.error }} />;
  return (
    <div className="space-y-3">
      <BalanceChips balances={state.data.balances} />
      <LedgerTable entries={state.data.ledger} />
    </div>
  );
}
