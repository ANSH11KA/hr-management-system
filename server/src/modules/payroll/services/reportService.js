// Payroll reports for one run (rules in reportRules.js).
//   register, statutory summary: once calculated; anyone who may see runs
//     or salary (payroll.manage, payroll.approve, salary.read)
//   bank transfer list: approved or locked runs only, payroll.manage or
//     payroll.approve; full account numbers, so each export is recorded in
//     the run history (who and when, never the numbers or amounts).
import Employee from "../../employees/models/Employee.js";
import CompanyBankAccount from "../../organization/models/CompanyBankAccount.js";
import PayrollRun from "../models/PayrollRun.js";
import PayrollEntry from "../models/PayrollEntry.js";
import { objectId } from "../../../shared/validation/inputs.js";
import { decrypt } from "../../employees/utils/employeeEncryption.js";
import { decryptSecret } from "../../../shared/utils/secretField.js";
import { bankTransferList, bankTransferTable, registerTable, salaryAccountOf, statutorySummary, statutoryTable } from "./reportRules.js";

const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });

const runFor = async (runId, statuses, why) => {
  objectId(runId, { label: "Run", required: true });
  const run = await PayrollRun.findById(runId).select("company month status paymentDate snapshot.company").populate("company", "name").lean();
  if (!run) throw fail(404, "Payroll run not found.");
  if (!statuses.includes(run.status)) throw fail(409, why);
  return run;
};

const entriesOf = (run) => PayrollEntry.find({ run: run._id }).select("employee employeeSnapshot result").sort({ "employeeSnapshot.employeeId": 1 }).lean();

const CALCULATED = ["calculated", "under_review", "approved", "locked"];

const fileBase = (run, what) => `${what}-${String(run.company?.name || "company").replace(/[^A-Za-z0-9]+/g, "-")}-${run.month}`;

export const register = async (runId) => {
  const run = await runFor(runId, CALCULATED, "Calculate the run first.");
  const table = registerTable(await entriesOf(run));
  return { run: { _id: run._id, month: run.month, status: run.status, company: run.company?.name || "" }, ...table, fileName: `${fileBase(run, "payroll-register")}.csv` };
};

export const statutory = async (runId, part = null) => {
  const run = await runFor(runId, CALCULATED, "Calculate the run first.");
  const summary = statutorySummary(await entriesOf(run));
  const out = { run: { _id: run._id, month: run.month, status: run.status, company: run.company?.name || "" }, summary };
  if (part) return { ...out, ...statutoryTable(summary, part), fileName: `${fileBase(run, `statutory-${part}`)}.csv` };
  return out;
};

const plain = (decryptFn, value) => {
  try {
    return value ? String(decryptFn(value) || "") : "";
  } catch {
    return "";
  }
};

// { csv: false } -> preview without account numbers (last 4 only);
// { csv: true } -> the file's table, and the export is recorded.
export const bankTransfer = async (runId, user, { csv = false } = {}) => {
  const run = await runFor(runId, ["approved", "locked"], "The bank transfer list is available once the run is approved.");
  const accounts = await CompanyBankAccount.find({ company: run.company?._id || run.company }).select("+accountNumberEncrypted").lean();
  const debit = salaryAccountOf(accounts);
  const entries = await entriesOf(run);
  const employees = await Employee.find({ _id: { $in: entries.map((e) => e.employee) } })
    .select("bank.accountHolderName bank.bankName bank.ifscCode +bank.accountNumber")
    .lean();
  const bankByEmployee = new Map(
    employees.map((e) => [String(e._id), { holder: e.bank?.accountHolderName || "", bankName: e.bank?.bankName || "", ifsc: e.bank?.ifscCode || "", accountNumber: plain(decrypt, e.bank?.accountNumber) }])
  );
  const list = bankTransferList(run, entries, bankByEmployee, debit);
  const meta = { run: { _id: run._id, month: run.month, status: run.status, company: run.company?.name || "" } };
  if (!csv) {
    return {
      ...meta,
      narration: list.narration,
      debit: list.debit,
      rows: list.rows.map(({ accountNumber, ...row }) => ({ ...row, accountLast4: accountNumber.slice(-4) })),
      problems: list.problems,
      warnings: list.warnings,
      total: list.total,
    };
  }
  if (!list.rows.length) throw fail(409, "Nobody can be paid by bank transfer yet: fix the problems listed first.");
  const debitNumber = plain(decryptSecret, debit.accountNumberEncrypted);
  if (!debitNumber) throw fail(409, "The company's salary account number can't be read. Check the encryption key.");
  await PayrollRun.updateOne(
    { _id: run._id },
    { $push: { history: { action: "bank_list_exported", from: run.status, to: run.status, at: new Date(), by: user._id, note: `${list.rows.length} transfer(s)${list.problems.length ? `, ${list.problems.length} left out` : ""}` } } }
  );
  return { ...meta, ...bankTransferTable(list, debitNumber), fileName: `${fileBase(run, "bank-transfer")}.csv` };
};
