// Bank transfer list preview (last 4 digits only) and the CSV download
// with full account numbers (each download is recorded in the run history).
import { useEffect, useState } from "react";
import { Download } from "lucide-react";

import { payrollApi, downloads } from "../payrollApi";
import { money } from "../payrollFormat";
import { Loading, Notice } from "../payrollUi";
import { buttonClass, errorNotice, tableClass } from "../payrollStyles";

export default function BankTransferPanel({ runId }) {
  const [list, setList] = useState(null);
  const [notice, setNotice] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    payrollApi
      .bankTransfer(runId)
      .then((out) => live && setList(out))
      .catch((error) => live && setNotice(errorNotice(error, "Unable to prepare the bank transfer list.")));
    return () => {
      live = false;
    };
  }, [runId]);

  const download = async () => {
    setBusy(true);
    try {
      await downloads.bankTransfer(runId);
    } catch (error) {
      setNotice({ kind: "error", text: error.message });
    } finally {
      setBusy(false);
    }
  };

  if (!list) return <div className="p-4">{notice ? <Notice notice={notice} /> : <Loading />}</div>;

  return (
    <div className="space-y-3 p-4">
      <Notice notice={notice} onClose={() => setNotice(null)} />
      <p className="text-sm text-slate-600">
        Paid from {list.debit.bankName || "the salary account"} ending {list.debit.accountLast4} ({list.debit.ifsc}). Narration: “{list.narration}”.
      </p>
      {list.problems.length > 0 && (
        <Notice
          notice={{
            kind: "warning",
            text: `${list.problems.length} employee(s) are left out of the file:`,
            fields: Object.fromEntries(list.problems.map((p) => [`${p.employeeId} ${p.name}`, p.problem])),
          }}
        />
      )}
      {list.warnings.length > 0 && <Notice notice={{ kind: "info", text: list.warnings.map((w) => w.warning).join(" ") }} />}
      <div className={tableClass.wrap}>
        <table className={`${tableClass.table} min-w-[560px]`}>
          <thead className={tableClass.head}>
            <tr>
              <th className={tableClass.th}>Employee</th>
              <th className={tableClass.th}>Account</th>
              <th className={tableClass.th}>IFSC</th>
              <th className={`${tableClass.th} text-right`}>Amount</th>
            </tr>
          </thead>
          <tbody>
            {list.rows.map((row) => (
              <tr key={row.employeeId} className={tableClass.row}>
                <td className={tableClass.td}>
                  {row.employeeId} {row.holder}
                </td>
                <td className={tableClass.td}>•••• {row.accountLast4}</td>
                <td className={tableClass.td}>{row.ifsc}</td>
                <td className={`${tableClass.td} text-right`}>{money(row.amount)}</td>
              </tr>
            ))}
            <tr className={`${tableClass.row} font-semibold`}>
              <td className={tableClass.td} colSpan={3}>
                Total ({list.rows.length} transfer(s))
              </td>
              <td className={`${tableClass.td} text-right`}>{money(list.total)}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <button type="button" disabled={busy || list.rows.length === 0} onClick={download} className={buttonClass.primary}>
        <Download size={14} /> Download CSV (full account numbers)
      </button>
      <p className="text-xs text-slate-500">The download is recorded in the run history. Keep the file safe and delete it after uploading it to the bank.</p>
    </div>
  );
}
