// Payslips: an employee sees and downloads only their own, and only from a
// locked run; holders of salary.read, payroll.manage or payroll.approve see
// any (before locking, marked NOT FINAL). PDFs are generated on demand from
// the run's snapshot, never stored. Locking a run notifies each employee
// (no amounts; the email is only a sign-in link) and the payroll team.
import PayrollRun from "../models/PayrollRun.js";
import PayrollEntry from "../models/PayrollEntry.js";
import Company from "../../organization/models/Company.js";
import { objectId } from "../../../shared/validation/inputs.js";
import { findUsersWithPermission } from "../../users/services/permissionService.js";
import { notify } from "../../notifications/services/notify.js";
import { afterLock } from "./runService.js";
import { monthLabel } from "./payrollSettingsRules.js";
import { payslipFileName, payslipView } from "./payslipView.js";
import { renderPayslipPdf } from "./payslipPdf.js";

const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });

export const PAYROLL_VIEW_PERMISSIONS = Object.freeze(["salary.read", "payroll.manage", "payroll.approve"]);
export const canSeeAnyPayslip = (permissions = []) => PAYROLL_VIEW_PERMISSIONS.some((code) => permissions.includes(code));

const listView = (entry, run) => ({
  _id: entry._id,
  month: entry.month,
  monthLabel: monthLabel(entry.month),
  final: Boolean(entry.published),
  company: run?.snapshot?.company?.name || "",
  paymentDate: run?.paymentDate || "",
  gross: entry.result?.gross ?? 0,
  totalDeductions: entry.result?.totalDeductions ?? 0,
  net: entry.result?.net ?? 0,
  // Simple payroll: a salary slip with no statutory deductions.
  simple: (run?.snapshot?.settings?.mode || entry.result?.mode) === "simple",
});

const withRuns = async (entries) => {
  const runs = new Map((await PayrollRun.find({ _id: { $in: entries.map((e) => e.run) } }).select("snapshot.company snapshot.settings.mode paymentDate month").lean()).map((r) => [String(r._id), r]));
  return entries.map((entry) => listView(entry, runs.get(String(entry.run))));
};

// GET /payslips/me: own payslips from locked runs, newest first.
export const myPayslips = async (employee) => {
  const entries = await PayrollEntry.find({ employee: employee._id, published: true }).select("run month result.gross result.totalDeductions result.net published").sort({ month: -1 }).lean();
  return { payslips: await withRuns(entries) };
};

// GET /payroll/employees/:employeeId/payslips (payroll viewers): every month.
export const employeePayslips = async (employeeId) => {
  objectId(employeeId, { label: "Employee", required: true });
  const entries = await PayrollEntry.find({ employee: employeeId }).select("run month result.gross result.totalDeductions result.net published").sort({ month: -1 }).lean();
  return { payslips: await withRuns(entries) };
};

// The PDF. own: the request is for the user's own payslip (employee given).
export const payslipPdf = async (entryId, { employee = null, permissions = [], own = false }) => {
  objectId(entryId, { label: "Payslip", required: true });
  const entry = await PayrollEntry.findById(entryId).lean();
  if (!entry) throw fail(404, "Payslip not found.");
  const mine = employee && String(entry.employee) === String(employee._id);
  if (own) {
    // Someone else's id or an unreleased payslip look the same: not found.
    if (!mine || !entry.published) throw fail(404, "Payslip not found.");
  } else if (!canSeeAnyPayslip(permissions)) {
    throw fail(403, "You can only download your own payslips.");
  }
  const run = await PayrollRun.findById(entry.run).select("month paymentDate snapshot.company snapshot.settings.mode status").lean();
  if (!run) throw fail(404, "Payslip not found.");
  const buffer = await renderPayslipPdf(payslipView(run, entry));
  return { buffer, fileName: payslipFileName(run, entry) };
};

// After locking: notify each employee and the payroll team.
export const notifyLocked = async (run, user) => {
  const entries = await PayrollEntry.find({ run: run._id, published: true }).select("employee").populate({ path: "employee", select: "user" }).lean();
  const label = monthLabel(run.month);
  const employees = entries
    .map((e) => e.employee?.user)
    .filter(Boolean)
    .map((recipient) => ({
      recipientRole: "user",
      recipient,
      type: "PAYSLIP_AVAILABLE",
      title: "Payslip available",
      message: `Your payslip for ${label} is available.`,
      link: "/my-payslips",
      dedupeKey: `payslip:${run._id}`,
    }));
  const company = await Company.findById(run.company).select("name").lean();
  const team = new Set();
  for (const code of ["payroll.manage", "payroll.approve"]) for (const id of await findUsersWithPermission(code)) team.add(String(id));
  team.delete(String(user?._id));
  const processed = [...team].map((recipient) => ({
    recipientRole: "user",
    recipient,
    type: "PAYROLL_PROCESSED",
    title: "Payroll processed",
    message: `Payroll for ${company?.name || "the company"}, ${label} is locked and the payslips are released.`,
    link: `/payroll?run=${run._id}`,
    dedupeKey: `payroll-processed:${run._id}`,
  }));
  try {
    await notify([...employees, ...processed], { ordered: false });
  } catch (error) {
    // A repeated lock can't happen; a duplicate key only means "already sent".
    if (error?.code !== 11000 && !error?.writeErrors) throw error;
  }
  return { employees: employees.length, team: processed.length };
};

afterLock.handlers.push(notifyLocked);
