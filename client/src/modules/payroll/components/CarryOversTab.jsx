// Corrections approved for locked months, waiting to be paid (arrears) or
// recovered in the next run, and the last ones applied.
import { useEffect, useState } from "react";

import { payrollApi } from "../payrollApi";
import { dateTime, monthLabel, money } from "../payrollFormat";
import { Card, Empty, Loading, Notice } from "../payrollUi";
import { errorNotice, tableClass } from "../payrollStyles";

const SOURCES = {
  regularisation: "Attendance regularisation",
  manual_entry: "HR manual entry",
  leave_approval: "Leave approved",
  leave_override: "Leave decision changed",
  leave_reevaluation: "Leave re-evaluated",
};

const nameOf = (employee) => [employee?.employeeId, [employee?.personal?.firstName, employee?.personal?.lastName].filter(Boolean).join(" ")].filter(Boolean).join(" ");

export default function CarryOversTab({ companyId }) {
  const [data, setData] = useState(null);
  const [notice, setNotice] = useState(null);

  useEffect(() => {
    let live = true;
    payrollApi
      .carryOvers(companyId)
      .then((out) => live && setData(out))
      .catch((error) => live && setNotice(errorNotice(error, "Unable to load carry-overs.")));
    return () => {
      live = false;
    };
  }, [companyId]);

  if (!data) return notice ? <Notice notice={notice} /> : <Loading />;

  return (
    <div className="space-y-4">
      <Card title="Pending carry-overs" subtitle="Corrections approved after their month was locked. The locked payslips never change; the next run pays or recovers the difference.">
        {data.pending.length === 0 ? (
          <Empty title="Nothing pending." />
        ) : (
          <div className={tableClass.wrap}>
            <table className={`${tableClass.table} min-w-[760px]`}>
              <thead className={tableClass.head}>
                <tr>
                  <th className={tableClass.th}>Employee</th>
                  <th className={tableClass.th}>Locked month</th>
                  <th className={tableClass.th}>Dates</th>
                  <th className={tableClass.th}>What changed</th>
                  <th className={tableClass.th}>Next run</th>
                </tr>
              </thead>
              <tbody>
                {data.pending.map((item) => (
                  <tr key={item._id} className={tableClass.row}>
                    <td className={tableClass.td}>{nameOf(item.employee)}</td>
                    <td className={tableClass.td}>{monthLabel(item.month)}</td>
                    <td className={tableClass.td}>{(item.dates || []).join(", ")}</td>
                    <td className={tableClass.td}>
                      {SOURCES[item.source] || item.source}
                      {item.reason ? <p className="text-xs text-slate-500">{item.reason}</p> : null}
                      <p className="text-xs text-slate-400">
                        {item.by?.name ? `${item.by.name} · ` : ""}
                        {dateTime(item.createdAt)}
                      </p>
                    </td>
                    <td className={tableClass.td}>
                      {item.preview ? (
                        item.preview.amount === 0 ? (
                          <span className="text-slate-500">No pay difference</span>
                        ) : (
                          <>
                            <span className={item.preview.amount > 0 ? "font-semibold text-green-700" : "font-semibold text-red-700"}>
                              {item.preview.amount > 0 ? "Arrears " : "Recovery "}
                              {money(Math.abs(item.preview.amount))}
                            </span>
                            <p className="text-xs text-slate-500">{item.preview.label}</p>
                          </>
                        )
                      ) : (
                        <span className="text-slate-500">Worked out at the next calculation</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card title="Recently applied">
        {data.applied.length === 0 ? (
          <Empty title="None yet." />
        ) : (
          <ul className="divide-y divide-slate-100 text-sm">
            {data.applied.map((item) => (
              <li key={item._id} className="px-4 py-2">
                <span className="font-semibold text-slate-700">{nameOf(item.employee)}</span>
                <span className="ml-2 text-slate-500">
                  {monthLabel(item.month)} ({(item.dates || []).join(", ")}) → paid in {monthLabel(item.appliedMonth)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
