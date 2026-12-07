// The salary records from before salary assignments (read-only). New
// salaries are set in Salaries; nothing here is migrated automatically
// (the proposal script suggests assignments for HR to confirm).
import { useEffect, useState } from "react";

import api from "../../../api";
import { Card, Empty, Loading, Notice } from "../payrollUi";
import { errorNotice, tableClass } from "../payrollStyles";

const inr = (rupees) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 }).format(Number(rupees) || 0);
const day = (value) => (value ? new Date(value).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Kolkata" }) : "—");

export default function OldStructuresTab() {
  const [rows, setRows] = useState(null);
  const [notice, setNotice] = useState(null);

  useEffect(() => {
    let live = true;
    api
      .get("/payroll")
      .then((response) => live && setRows(response.data?.salaries || []))
      .catch((error) => live && setNotice(errorNotice(error, "Unable to load the old salary records.")));
    return () => {
      live = false;
    };
  }, []);

  if (!rows) return notice ? <Notice notice={notice} /> : <Loading />;

  return (
    <Card title="Old salary records (read-only)" subtitle="Kept for reference. Amounts are rupees a month as they were entered.">
      {rows.length === 0 ? (
        <Empty title="No old records." />
      ) : (
        <div className={tableClass.wrap}>
          <table className={`${tableClass.table} min-w-[720px]`}>
            <thead className={tableClass.head}>
              <tr>
                <th className={tableClass.th}>Employee</th>
                <th className={`${tableClass.th} text-right`}>Basic</th>
                <th className={`${tableClass.th} text-right`}>HRA</th>
                <th className={tableClass.th}>Allowances / deductions</th>
                <th className={tableClass.th}>Effective</th>
                <th className={tableClass.th}>Status</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row._id} className={tableClass.row}>
                  <td className={tableClass.td}>
                    {row.employee?.user?.name || "Employee"} <span className="text-xs text-slate-500">{row.employee?.employeeId}</span>
                  </td>
                  <td className={`${tableClass.td} text-right`}>{inr(row.basicSalary)}</td>
                  <td className={`${tableClass.td} text-right`}>{inr(row.hra)}</td>
                  <td className={tableClass.td}>
                    {[...(row.allowances || []).map((a) => `+ ${a.name} ${inr(a.amount)}`), ...(row.deductions || []).map((d) => `− ${d.name} ${inr(d.amount)}`)].join(", ") || "—"}
                  </td>
                  <td className={tableClass.td}>
                    {day(row.effectiveFrom)} → {row.effectiveTo ? day(row.effectiveTo) : "…"}
                  </td>
                  <td className={tableClass.td}>{row.status}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
