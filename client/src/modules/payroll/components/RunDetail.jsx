// One payroll run: totals, flags, employees, one-off lines, the workflow
// (calculate, submit, return, approve, lock), reports and history.
import { useCallback, useState } from "react";
import { ArrowLeft, Calculator, CheckCircle2, Download, Lock, RefreshCw, Send, Undo2 } from "lucide-react";

import { payrollApi, downloads } from "../payrollApi";
import { MODE_LABELS, RUN_STATUS, SIMPLE_MODE_NOTE, currentMonth, dateTime, has, isSimpleRun, monthLabel, money } from "../payrollFormat";
import { Badge, Card, Empty, Loading, Notice } from "../payrollUi";
import { buttonClass, errorNotice, tableClass } from "../payrollStyles";
import EntryPanel from "./EntryPanel";
import BankTransferPanel from "./BankTransferPanel";
import { useApi } from "../useApi";

const flagTone = (level) => (level === "blocking" ? "bg-red-50 text-red-700" : "bg-amber-50 text-amber-700");

export default function RunDetail({ runId, user, onBack }) {
  const { data, error: loadError, loading, reload: load } = useApi(useCallback(() => payrollApi.run(runId), [runId]));
  const [thisMonth] = useState(currentMonth);
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState(null);
  // An action waiting for confirmation in the page (never a browser popup):
  // { key, text, call } or, for Return, { key: "return", note: true }.
  const [pending, setPending] = useState(null);
  const [returnNote, setReturnNote] = useState("");
  const [noteError, setNoteError] = useState("");
  const [openEntry, setOpenEntry] = useState(null);
  const [showBank, setShowBank] = useState(false);

  const canManage = has(user, "payroll.manage");
  const canApprove = has(user, "payroll.approve");

  const act = async (key, call, confirmText) => {
    if (confirmText) {
      setPending({ key, text: confirmText, call });
      return;
    }
    setPending(null);
    setBusy(key);
    setNotice(null);
    try {
      const out = await call();
      const warning = out?.unverified?.length > 0;
      setNotice({ kind: warning ? "warning" : "success", text: out?.message || "Done." });
      load();
    } catch (error) {
      setNotice(errorNotice(error));
    } finally {
      setBusy("");
    }
  };

  const fileAction = async (key, call) => {
    setBusy(key);
    setNotice(null);
    try {
      await call();
    } catch (error) {
      setNotice({ kind: "error", text: error.message });
    } finally {
      setBusy("");
    }
  };

  if (loading && !data) return <Loading text="Loading the payroll run..." />;
  if (!data) return <Notice notice={loadError ? errorNotice(loadError, "Unable to load the run.") : notice} />;

  const { run, entries, unverifiedRules = [], unverifiedAllowed } = data;
  const status = RUN_STATUS[run.status] || RUN_STATUS.draft;
  const calculated = Boolean(run.calculatedAt);
  // Runs calculated with absences left out of loss of pay show them.
  const absencesShown = run.snapshot?.settings?.deductAbsences === false;
  const totals = run.totals || {};
  const editable = ["draft", "calculated", "under_review"].includes(run.status);
  const monthEnded = run.month < thisMonth;

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <button type="button" onClick={onBack} className={buttonClass.small}>
            <ArrowLeft size={14} /> All runs
          </button>
          <div>
            <h2 className="text-lg font-bold text-slate-800">
              {run.company?.name || "Company"} · {monthLabel(run.month)}
            </h2>
            <p className="text-xs text-slate-500">
              <Badge tone={status.tone}>{status.label}</Badge>
              {run.paymentDate ? <span className="ml-2">Pay date {run.paymentDate}</span> : null}
            </p>
          </div>
        </div>
        <button type="button" onClick={load} disabled={loading} className={buttonClass.secondary}>
          <RefreshCw size={15} className={loading ? "animate-spin" : ""} /> Refresh
        </button>
      </div>

      <Notice notice={notice} onClose={() => setNotice(null)} />

      {unverifiedRules.length > 0 && (
        <Notice
          notice={{
            kind: unverifiedAllowed ? "warning" : "error",
            text: unverifiedAllowed
              ? `Statutory rules used here are not verified (${unverifiedRules.join(", ")}). Approval is allowed on this development database only, with a warning.`
              : `Approval is refused until these statutory rules are verified: ${unverifiedRules.join(", ")}. Verify them in Statutory rules.`,
          }}
        />
      )}

      {calculated && isSimpleRun(run) && (
        <Notice
          notice={{
            kind: "info",
            text: `${MODE_LABELS.simple}: ${SIMPLE_MODE_NOTE}. Pay is the monthly salary for the days employed, less approved unpaid leave (half days count half), in whole rupees.${run.snapshot?.settings?.deductAbsences ? " Absences without leave are deducted too." : " Absences without leave are not deducted; they are listed per person so you can add a deduction line if you choose."}`,
          }}
        />
      )}

      {totals.blocking > 0 && (
        <Notice notice={{ kind: "error", text: `${totals.blocking} employee(s) have a blocking issue. Fix them (see the flags below) and recalculate before submitting.` }} />
      )}

      <div className={`grid grid-cols-2 gap-3 ${isSimpleRun(run) ? "md:grid-cols-4" : "md:grid-cols-5"}`}>
        {[
          ["Employees", totals.employees ?? 0, false],
          ["Gross", totals.gross, true],
          ["Deductions", totals.deductions, true],
          ["Net pay", totals.net, true],
          ...(isSimpleRun(run) ? [] : [["Employer cost", totals.employer, true]]),
        ].map(([label, value, isMoney]) => (
          <div key={label} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <p className="text-xs text-slate-500">{label}</p>
            <p className="mt-1 text-lg font-bold text-slate-800">{isMoney ? money(value ?? 0) : value}</p>
          </div>
        ))}
      </div>

      <Card
        title="Workflow"
        subtitle="Calculate as often as needed until approval. The approver must be someone who didn't prepare the run."
        actions={
          <>
            {canManage && editable && (
              <button type="button" disabled={Boolean(busy)} onClick={() => act("calculate", () => payrollApi.calculate(run._id))} className={buttonClass.primary}>
                <Calculator size={15} /> {busy === "calculate" ? "Calculating..." : calculated ? "Recalculate" : "Calculate"}
              </button>
            )}
            {canManage && run.status === "calculated" && (
              <button type="button" disabled={Boolean(busy)} onClick={() => act("submit", () => payrollApi.submit(run._id))} className={buttonClass.secondary}>
                <Send size={15} /> Submit for review
              </button>
            )}
            {(canManage || canApprove) && run.status === "under_review" && (
              <button
                type="button"
                disabled={Boolean(busy)}
                onClick={() => {
                  setReturnNote("");
                  setNoteError("");
                  setPending({ key: "return", note: true });
                }}
                className={buttonClass.secondary}
              >
                <Undo2 size={15} /> Return
              </button>
            )}
            {canApprove && run.status === "under_review" && (
              <button type="button" disabled={Boolean(busy)} onClick={() => act("approve", () => payrollApi.approve(run._id), `Approve payroll for ${monthLabel(run.month)}? Payslips can't change after approval.`)} className={buttonClass.primary}>
                <CheckCircle2 size={15} /> Approve
              </button>
            )}
            {(canManage || canApprove) && run.status === "approved" && (
              <button
                type="button"
                disabled={Boolean(busy) || !monthEnded}
                title={monthEnded ? "" : "A run can be locked once its month has ended."}
                onClick={() => act("lock", () => payrollApi.lock(run._id), `Lock ${monthLabel(run.month)}? Employees get their payslips, and later corrections for this month go into the next run.`)}
                className={buttonClass.primary}
              >
                <Lock size={15} /> Lock and release payslips
              </button>
            )}
          </>
        }
      >
        {pending && (
          <div role="group" aria-label="Confirm" className="m-4 space-y-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
            {pending.note ? (
              <label className="block">
                <span className="mb-1 block font-semibold">Why is it going back to the preparer?</span>
                <textarea
                  value={returnNote}
                  onChange={(e) => {
                    setReturnNote(e.target.value);
                    setNoteError("");
                  }}
                  maxLength={500}
                  rows={2}
                  aria-invalid={Boolean(noteError)}
                  aria-describedby={noteError ? "return-note-error" : undefined}
                  className="w-full rounded-lg border border-amber-300 bg-white p-2 text-slate-800"
                />
                {noteError && (
                  <span id="return-note-error" className="mt-1 block text-xs text-red-700">
                    {noteError}
                  </span>
                )}
              </label>
            ) : (
              <p>{pending.text}</p>
            )}
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={Boolean(busy)}
                onClick={() => {
                  if (pending.note) {
                    if (!returnNote.trim()) return setNoteError("Say what needs changing.");
                    return act("return", () => payrollApi.returnRun(run._id, returnNote.trim()));
                  }
                  return act(pending.key, pending.call);
                }}
                className={buttonClass.primary}
              >
                {pending.note ? "Return the run" : pending.key === "approve" ? "Yes, approve" : pending.key === "lock" ? "Yes, lock" : "Confirm"}
              </button>
              <button type="button" disabled={Boolean(busy)} onClick={() => setPending(null)} className={buttonClass.secondary}>
                Cancel
              </button>
            </div>
          </div>
        )}
        {run.status === "approved" && !monthEnded && <p className="px-4 py-3 text-xs text-slate-500">This run can be locked once {monthLabel(run.month)} has ended.</p>}
        {run.status === "locked" && <p className="px-4 py-3 text-xs text-slate-500">Locked: payslips are available to employees. Corrections for this month are carried into the next run.</p>}
      </Card>

      {calculated && (
        <Card
          title="Reports"
          subtitle="CSV files open in a spreadsheet."
          actions={
            <>
              <button type="button" disabled={Boolean(busy)} onClick={() => fileAction("register", () => downloads.register(run._id))} className={buttonClass.small}>
                <Download size={13} /> Payroll register
              </button>
              {(isSimpleRun(run) ? [] : ["pf", "esi", "pt", "lwf"]).map((part) => (
                <button key={part} type="button" disabled={Boolean(busy)} onClick={() => fileAction(part, () => downloads.statutory(run._id, part))} className={buttonClass.small}>
                  <Download size={13} /> {part.toUpperCase()}
                </button>
              ))}
              {(canManage || canApprove) && ["approved", "locked"].includes(run.status) && (
                <button type="button" onClick={() => setShowBank((v) => !v)} className={buttonClass.small}>
                  Bank transfer list
                </button>
              )}
            </>
          }
        >
          {showBank && <BankTransferPanel runId={run._id} />}
        </Card>
      )}

      {run.excluded?.length > 0 && (
        <Card title="Left out of this run" subtitle="Employees employed this month who couldn't be paid.">
          <ul className="divide-y divide-slate-100 text-sm">
            {run.excluded.map((item) => (
              <li key={String(item.employee)} className="px-4 py-2">
                <span className="font-semibold text-slate-700">
                  {item.employeeId} {item.name}
                </span>
                <span className="ml-2 text-slate-500">{item.reason}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card title="Employees" subtitle={editable ? "Open an employee to see the payslip lines or add a one-off line." : "Open an employee to see the payslip lines."}>
        {entries.length === 0 ? (
          <Empty title={calculated ? "Nobody was paid in this run." : "Not calculated yet."} text={calculated ? "" : "Calculate the run to see each employee's pay."} />
        ) : (
          <div className={tableClass.wrap}>
            <table className={`${tableClass.table} min-w-[820px]`}>
              <thead className={tableClass.head}>
                <tr>
                  <th className={tableClass.th}>Employee</th>
                  <th className={tableClass.th}>{isSimpleRun(run) ? "Paid / unpaid leave days" : "Paid / LOP days"}</th>
                  {absencesShown && <th className={tableClass.th}>Absent, not deducted</th>}
                  <th className={`${tableClass.th} text-right`}>Gross</th>
                  <th className={`${tableClass.th} text-right`}>Deductions</th>
                  <th className={`${tableClass.th} text-right`}>Net</th>
                  <th className={tableClass.th}>Flags</th>
                </tr>
              </thead>
              <tbody>
                {entries.map((entry) => (
                  <tr key={entry._id} className={`${tableClass.row} cursor-pointer hover:bg-slate-50`} onClick={() => setOpenEntry(entry._id)}>
                    <td className={tableClass.td}>
                      <p className="font-semibold text-slate-800">{entry.name || "Employee"}</p>
                      <p className="text-xs text-slate-500">
                        {entry.employeeId} {entry.department ? `· ${entry.department}` : ""} {entry.oneOffs ? `· ${entry.oneOffs} one-off line(s)` : ""}
                      </p>
                    </td>
                    <td className={tableClass.td}>
                      {entry.days ? `${entry.days.paid} / ${entry.days.lop}` : "—"}
                    </td>
                    {absencesShown && <td className={tableClass.td}>{entry.notDeductedDays ? `${entry.notDeductedDays} day${entry.notDeductedDays === 1 ? "" : "s"}` : "—"}</td>}
                    <td className={`${tableClass.td} text-right`}>{money(entry.gross)}</td>
                    <td className={`${tableClass.td} text-right`}>{money(entry.totalDeductions)}</td>
                    <td className={`${tableClass.td} text-right font-semibold`}>{money(entry.net)}</td>
                    <td className={tableClass.td}>
                      <div className="flex flex-wrap gap-1">
                        {(entry.flags || []).map((flag) => (
                          <span key={flag.code} title={flag.message}>
                            <Badge tone={flagTone(flag.level)}>{flag.code.replace(/_/g, " ")}</Badge>
                          </span>
                        ))}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card title="History">
        <ul className="divide-y divide-slate-100 text-sm">
          {[...(run.history || [])].reverse().map((item, index) => (
            <li key={index} className="px-4 py-2">
              <span className="font-semibold text-slate-700">{item.action.replace(/_/g, " ")}</span>
              <span className="ml-2 text-slate-500">
                {item.by?.name || "System"} · {dateTime(item.at)}
              </span>
              {item.note ? <p className="text-xs text-slate-500">{item.note}</p> : null}
            </li>
          ))}
        </ul>
      </Card>

      {openEntry && (
        <EntryPanel
          runId={run._id}
          entryId={openEntry}
          editable={editable && canManage && calculated}
          canDownload={has(user, "salary.read", "payroll.manage", "payroll.approve")}
          onClose={() => setOpenEntry(null)}
          onChanged={load}
        />
      )}
    </div>
  );
}
