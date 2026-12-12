// My payslips: one per month from locked payroll runs, newest first, with
// the PDF (generated on demand). Nobody else's payslips are reachable here.
import { useCallback, useState } from "react";
import { Download, ReceiptText } from "lucide-react";

import api from "../../api";
import { downloads } from "./payrollApi";
import { SIMPLE_MODE_NOTE, money } from "./payrollFormat";
import { Card, Empty, Loading, Notice } from "./payrollUi";
import { buttonClass, errorNotice, tableClass } from "./payrollStyles";
import { useApi } from "./useApi";

export default function MyPayslipsPage() {
  const { data, error, loading } = useApi(useCallback(() => api.get("/payslips/me").then((response) => response.data), []));
  const [notice, setNotice] = useState(null);
  const [busy, setBusy] = useState("");
  const payslips = data?.payslips || [];

  const download = async (id) => {
    setBusy(id);
    setNotice(null);
    try {
      await downloads.myPayslip(id);
    } catch (err) {
      setNotice({ kind: "error", text: err.message });
    } finally {
      setBusy("");
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-3">
        <div className="grid h-11 w-11 place-items-center rounded-xl bg-indigo-100 text-indigo-600">
          <ReceiptText size={23} />
        </div>
        <div>
          <h1 className="text-2xl font-bold text-slate-800">My payslips</h1>
          <p className="text-sm text-slate-500">A payslip appears here once that month's payroll is locked.</p>
        </div>
      </div>

      <Notice notice={notice} onClose={() => setNotice(null)} />
      {error && <Notice notice={errorNotice(error, "Unable to load your payslips.")} />}

      <Card title="Monthly history">
        {loading && !data ? (
          <Loading />
        ) : payslips.length === 0 ? (
          <Empty title="No payslips yet." text="You'll be notified when your first one is available." />
        ) : (
          <div className={tableClass.wrap}>
            <table className={`${tableClass.table} min-w-[560px]`}>
              <thead className={tableClass.head}>
                <tr>
                  <th className={tableClass.th}>Month</th>
                  <th className={`${tableClass.th} text-right`}>Gross</th>
                  <th className={`${tableClass.th} text-right`}>Deductions</th>
                  <th className={`${tableClass.th} text-right`}>Net pay</th>
                  <th className={tableClass.th}>Paid on</th>
                  <th className={tableClass.th} />
                </tr>
              </thead>
              <tbody>
                {payslips.map((slip) => (
                  <tr key={slip._id} className={tableClass.row}>
                    <td className={`${tableClass.td} font-semibold text-slate-800`}>
                      {slip.monthLabel}
                      {slip.company ? <p className="text-xs font-normal text-slate-500">{slip.company}</p> : null}
                      {slip.simple ? <p className="text-xs font-normal text-slate-600">Salary slip: {SIMPLE_MODE_NOTE.charAt(0).toLowerCase() + SIMPLE_MODE_NOTE.slice(1)}</p> : null}
                    </td>
                    <td className={`${tableClass.td} text-right`}>{money(slip.gross)}</td>
                    <td className={`${tableClass.td} text-right`}>{money(slip.totalDeductions)}</td>
                    <td className={`${tableClass.td} text-right font-semibold`}>{money(slip.net)}</td>
                    <td className={tableClass.td}>{slip.paymentDate || "—"}</td>
                    <td className={`${tableClass.td} text-right`}>
                      <button type="button" disabled={Boolean(busy)} onClick={() => download(slip._id)} className={buttonClass.small}>
                        <Download size={13} /> {busy === slip._id ? "Preparing..." : "PDF"}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
