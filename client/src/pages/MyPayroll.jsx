// My salary: the salary in force (annual CTC, monthly gross and its
// earnings, estimated deductions and net), upcoming revisions, the salary
// history, and the earlier salary records (read-only).
import { useCallback } from "react";
import { Link } from "react-router-dom";
import { IndianRupee, ReceiptText } from "lucide-react";

import api from "../api";
import { useAuth } from "../hooks/useAuth";
import { ASSIGNMENT_REASONS, SIMPLE_MODE_NOTE, has, money } from "../modules/payroll/payrollFormat";
import { Card, Empty, Loading, Notice } from "../modules/payroll/payrollUi";
import { errorNotice, tableClass } from "../modules/payroll/payrollStyles";
import { useApi } from "../modules/payroll/useApi";

const inr = (rupees) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 }).format(Number(rupees) || 0);
const day = (value) => (value ? new Date(value).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Kolkata" }) : "—");

function Lines({ title, lines, totalLabel, total }) {
  return (
    <div>
      <h3 className="mb-1 text-xs font-bold uppercase tracking-wide text-slate-500">{title}</h3>
      <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 text-sm">
        {lines.length === 0 && <li className="px-3 py-2 text-slate-400">None</li>}
        {lines.map((line) => (
          <li key={line.code} className="flex justify-between px-3 py-1.5">
            <span>{line.name}</span>
            <span>{money(line.amount)}</span>
          </li>
        ))}
        {totalLabel && (
          <li className="flex justify-between bg-slate-50 px-3 py-1.5 font-semibold">
            <span>{totalLabel}</span>
            <span>{money(total)}</span>
          </li>
        )}
      </ul>
    </div>
  );
}

export default function MyPayroll() {
  const { user } = useAuth() || {};
  const { data, error, loading } = useApi(useCallback(() => api.get("/payroll/me").then((response) => response.data), []));
  const current = data?.assignment || null;
  // Simple payroll: a fixed monthly salary, no statutory deductions.
  const simple = data?.mode === "simple";
  const upcoming = data?.upcoming || [];
  const assignments = data?.assignments || [];
  const old = data?.history || [];

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <div className="grid h-11 w-11 place-items-center rounded-xl bg-indigo-100 text-indigo-600">
            <IndianRupee size={23} />
          </div>
          <div>
            <h1 className="text-2xl font-bold text-slate-800">My salary</h1>
            <p className="text-sm text-slate-500">Your salary as set by HR. Each month's actual pay is on your payslip.</p>
          </div>
        </div>
        {has(user, "payslip.own.read") && (
          <Link to="/my-payslips" className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50">
            <ReceiptText size={15} /> My payslips
          </Link>
        )}
      </div>

      {error && <Notice notice={errorNotice(error, "Unable to load your salary.")} />}

      {loading && !data ? (
        <Loading />
      ) : (
        <>
          <Card title="Current salary" subtitle={current ? `Since ${current.effectiveFrom}` : ""}>
            {!current ? (
              <Empty title="No salary is set for you yet." text="HR sets it; contact them if you think this is wrong." />
            ) : (
              <div className="space-y-4 p-4">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  {(simple
                    ? [
                        ["Monthly salary", current.gross],
                        ["A year (12 months)", current.gross * 12],
                      ]
                    : [
                        ["Annual CTC", current.annualCtc],
                        ["Monthly gross", current.gross],
                        ["Estimated net a month", current.estimatedNet],
                      ]
                  ).map(([label, value]) => (
                    <div key={label} className="rounded-2xl bg-slate-50 p-4">
                      <p className="text-xs text-slate-500">{label}</p>
                      <p className="mt-1 text-xl font-bold text-slate-800">{money(value)}</p>
                    </div>
                  ))}
                </div>
                {simple ? (
                  <p data-testid="simple-note" className="rounded-xl bg-blue-50 px-3 py-2 text-sm text-blue-800">
                    {SIMPLE_MODE_NOTE}. Each month you are paid this salary for the days you were employed, less any approved unpaid leave (a half day counts as half). Your salary slip shows the details.
                  </p>
                ) : (
                  <>
                    <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                      <Lines title="Monthly earnings" lines={current.earnings || []} totalLabel="Gross" total={current.gross} />
                      <Lines title="Estimated deductions" lines={current.deductions || []} totalLabel="Estimated net" total={current.estimatedNet} />
                      <Lines title="Employer contributions (part of CTC)" lines={current.employer || []} />
                    </div>
                    <p className="text-xs text-slate-500">Estimated before income tax (TDS), loss of pay and one-off lines.</p>
                  </>
                )}
              </div>
            )}
          </Card>

          {upcoming.length > 0 && (
            <Card title="Upcoming">
              <ul className="divide-y divide-slate-100 text-sm">
                {upcoming.map((a) => (
                  <li key={a._id} className="px-4 py-2">
                    From {a.effectiveFrom}: CTC {money(a.annualCtc)}, gross {money(a.gross)} a month ({ASSIGNMENT_REASONS[a.reason] || a.reason})
                  </li>
                ))}
              </ul>
            </Card>
          )}

          {assignments.length > 0 && (
            <Card title="Salary history">
              <div className={tableClass.wrap}>
                <table className={`${tableClass.table} min-w-[560px]`}>
                  <thead className={tableClass.head}>
                    <tr>
                      <th className={tableClass.th}>Period</th>
                      <th className={tableClass.th}>Reason</th>
                      <th className={`${tableClass.th} text-right`}>Annual CTC</th>
                      <th className={`${tableClass.th} text-right`}>Monthly gross</th>
                    </tr>
                  </thead>
                  <tbody>
                    {assignments.map((a) => (
                      <tr key={a._id} className={tableClass.row}>
                        <td className={tableClass.td}>
                          {a.effectiveFrom} → {a.effectiveTo || "now"}
                        </td>
                        <td className={tableClass.td}>{ASSIGNMENT_REASONS[a.reason] || a.reason}</td>
                        <td className={`${tableClass.td} text-right`}>{money(a.annualCtc)}</td>
                        <td className={`${tableClass.td} text-right`}>{money(a.gross)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}

          {old.length > 0 && (
            <Card title="Earlier salary records" subtitle="From before the current salary system. Read-only.">
              <ul className="divide-y divide-slate-100 text-sm">
                {old.map((row) => (
                  <li key={row._id} className="px-4 py-2">
                    {day(row.effectiveFrom)} → {row.effectiveTo ? day(row.effectiveTo) : "…"}: basic {inr(row.basicSalary)}, HRA {inr(row.hra)}
                    {(row.allowances || []).map((a) => `, ${a.name} ${inr(a.amount)}`).join("")}
                    {(row.deductions || []).map((d) => `, less ${d.name} ${inr(d.amount)}`).join("")} <span className="text-xs text-slate-400">({row.status})</span>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </>
      )}
    </div>
  );
}
