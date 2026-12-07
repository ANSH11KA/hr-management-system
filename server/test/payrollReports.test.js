// Payroll reports: register (columns per line, totals row), statutory
// summary (PF, ESI, PT and LWF by state), bank transfer list (the company's
// salary account, employees' current accounts, problems left out, export
// recorded, approved runs only).
import { afterEach, describe, mock, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import mongoose from "mongoose";
import crypto from "node:crypto";

import { bankTransferList, bankTransferTable, registerTable, salaryAccountOf, statutorySummary, statutoryTable } from "../src/modules/payroll/services/reportRules.js";
import * as reports from "../src/modules/payroll/services/reportService.js";
import { toCsv } from "../src/shared/utils/csv.js";
import { encrypt } from "../src/modules/employees/utils/employeeEncryption.js";
import { encryptSecret } from "../src/shared/utils/secretField.js";
import PayrollRun from "../src/modules/payroll/models/PayrollRun.js";
import PayrollEntry from "../src/modules/payroll/models/PayrollEntry.js";
import Employee from "../src/modules/employees/models/Employee.js";
import CompanyBankAccount from "../src/modules/organization/models/CompanyBankAccount.js";

process.env.COMPANY_DATA_KEY ||= crypto.randomBytes(32).toString("base64");
process.env.EMPLOYEE_DATA_KEY ||= crypto.randomBytes(32).toString("base64");

const oid = () => new mongoose.Types.ObjectId();
const R = (rupees) => Math.round(rupees * 100);
const chain = (value) => {
  const q = {};
  for (const m of ["select", "populate", "lean", "sort", "session", "limit"]) q[m] = () => q;
  q.then = (resolve, reject) => Promise.resolve(value).then(resolve, reject);
  return q;
};

// A: ₹6,00,000 a year in Karnataka (PF on the ceiling, PT ₹200, LWF in Dec).
// B: ₹20,000 gross in Maharashtra with ESI, 1 day LOP.
const a = {
  employee: oid(),
  employeeSnapshot: { employeeId: "E1", name: "Asha Rao", department: "Engineering", designation: "Engineer", state: "Karnataka", uan: "100200300400", bank: { accountLast4: "4321" } },
  result: {
    days: { paid: 31, lop: 0 },
    earnings: [{ code: "BASIC", name: "Basic", amount: R(24100) }, { code: "HRA", name: "HRA", amount: R(9640) }],
    deductions: [{ code: "PF", name: "Provident Fund", amount: R(1800) }, { code: "PT", name: "Professional Tax", amount: R(200) }, { code: "LWF", name: "Labour Welfare Fund", amount: R(50) }],
    employer: [{ code: "EMPLOYER_PF", name: "Employer PF", amount: R(1800) }, { code: "EMPLOYER_LWF", name: "Employer LWF", amount: R(100) }],
    gross: R(33740),
    totalDeductions: R(2050),
    net: R(31690),
    statutory: { pf: { wage: R(24100), base: R(15000), epsWage: R(15000), employee: R(1800), employer: R(1800), eps: R(1250), epf: R(550) }, esi: null, pt: { state: "Karnataka", amount: R(200) }, lwf: { state: "Karnataka", employee: R(50), employer: R(100) } },
    flags: [],
  },
};
const b = {
  employee: oid(),
  employeeSnapshot: { employeeId: "E2", name: "Ravi Kumar", department: "Ops", designation: "Associate", state: "Maharashtra", esicNumber: "3100123456", bank: { accountLast4: "9999" } },
  result: {
    days: { paid: 30, lop: 1 },
    earnings: [{ code: "BASIC", name: "Basic", amount: R(10000) }, { code: "SPECIAL", name: "Special Allowance", amount: R(9354.84) }],
    deductions: [{ code: "ESI", name: "ESI", amount: R(146) }, { code: "PT", name: "Professional Tax", amount: R(200) }],
    employer: [{ code: "EMPLOYER_ESI", name: "Employer ESI", amount: R(629.03) }],
    gross: R(19354.84),
    totalDeductions: R(346),
    net: R(19008.84),
    statutory: { pf: null, esi: { wage: R(19354.84), employee: R(146), employer: R(629.03) }, pt: { state: "Maharashtra", amount: R(200) }, lwf: null },
    flags: [{ level: "warning", code: "esi_not_registered", message: "x" }],
  },
};

afterEach(() => mock.restoreAll());

describe("payroll register", () => {
  test("one column per earning, deduction and employer line; totals reconcile", () => {
    const t = registerTable([a, b]);
    assert.deepEqual(t.headers, ["Employee ID", "Name", "Department", "Designation", "State", "Paid days", "LOP days", "Basic", "HRA", "Special Allowance", "Gross", "Provident Fund", "Professional Tax", "Labour Welfare Fund", "ESI", "Total deductions", "Net pay", "Employer PF", "Employer LWF", "Employer ESI", "Flags"]);
    assert.deepEqual(t.rows[1], ["E2", "Ravi Kumar", "Ops", "Associate", "Maharashtra", 30, 1, 10000, 0, 9354.84, 19354.84, 0, 200, 0, 146, 346, 19008.84, 0, 0, 629.03, "esi_not_registered"]);
    assert.deepEqual(t.rows[2], ["Total", "2 employee(s)", "", "", "", "", "", 34100, 9640, 9354.84, 53094.84, 1800, 400, 50, 146, 2396, 50698.84, 1800, 100, 629.03, ""]);
    assert.equal(t.totals.gross - t.totals.totalDeductions, t.totals.net);
    const csv = toCsv(t.headers, t.rows);
    assert.match(csv, /\r\nTotal,2 employee\(s\),,,,,,34100,9640,9354\.84,53094\.84,/);
    assert.deepEqual(registerTable([]).rows, []);
  });
});

describe("statutory summary", () => {
  const s = statutorySummary([a, b]);
  test("PF with UAN and the EPS / EPF split; ESI with ESIC number", () => {
    assert.deepEqual(s.pf.totals, { employees: 1, wage: R(24100), base: R(15000), employee: R(1800), eps: R(1250), epf: R(550), employer: R(1800) });
    assert.equal(s.pf.rows[0].uan, "100200300400");
    assert.deepEqual(s.esi.totals, { employees: 1, wage: R(19354.84), employee: R(146), employer: R(629.03) });
  });
  test("PT and LWF by state", () => {
    assert.deepEqual(s.pt.rows, [{ state: "Karnataka", employees: 1, amount: R(200) }, { state: "Maharashtra", employees: 1, amount: R(200) }]);
    assert.deepEqual(s.pt.totals, { employees: 2, amount: R(400) });
    assert.deepEqual(s.lwf.rows, [{ state: "Karnataka", employees: 1, employee: R(50), employer: R(100) }]);
  });
  test("CSV per part, with a totals row; an unknown part is a 400", () => {
    assert.deepEqual(statutoryTable(s, "pf").rows.at(-1), ["Total", "1 employee(s)", "", 24100, 15000, "", 1800, 1250, 550, 1800]);
    assert.deepEqual(statutoryTable(s, "pt").rows, [["Karnataka", 1, 200], ["Maharashtra", 1, 200], ["Total", 2, 400]]);
    assert.throws(() => statutoryTable(s, "gst"), (e) => e.statusCode === 400);
  });
});

describe("bank transfer list", () => {
  const account = (extra) => ({ status: "active", approvalStatus: "approved", verificationStatus: "verified", purposes: ["salary"], isPrimary: false, accountNumberLast4: "1111", ifsc: "HDFC0001234", holderName: "Acme Pvt Ltd", bankName: "HDFC Bank", ...extra });

  test("the company's salary account: approved, verified, primary if several; never a guess", () => {
    assert.equal(salaryAccountOf([account({ purposes: ["operations"], isPrimary: true }), account({ accountNumberLast4: "2222" })]).accountNumberLast4, "2222");
    assert.equal(salaryAccountOf([account(), account({ accountNumberLast4: "3333", isPrimary: true })]).accountNumberLast4, "3333");
    assert.throws(() => salaryAccountOf([account(), account({ accountNumberLast4: "2" })]), /none is primary/);
    assert.throws(() => salaryAccountOf([account({ approvalStatus: "pending_approval" }), account({ status: "closed" })]), /no approved bank account for salary/);
    assert.throws(() => salaryAccountOf([account({ verificationStatus: "pending" })]), /ending 1111 is not verified/);
  });

  test("pays the net to each employee's current account; problems are left out and listed; changed accounts warned", () => {
    const c = { employee: oid(), employeeSnapshot: { employeeId: "E3", name: "No Bank" }, result: { net: R(100) } };
    const z = { employee: oid(), employeeSnapshot: { employeeId: "E4", name: "Zero" }, result: { net: 0 } };
    const banks = new Map([
      [String(a.employee), { holder: "Asha Rao", accountNumber: "50100012344321", ifsc: "hdfc0000001", bankName: "HDFC Bank" }],
      [String(b.employee), { holder: "Ravi Kumar", accountNumber: "00012341234", ifsc: "SBIN0001234", bankName: "SBI" }],
      [String(c.employee), { holder: "No Bank", accountNumber: "", ifsc: "SBIN0001234" }],
    ]);
    const list = bankTransferList({ month: "2026-12" }, [a, b, c, z], banks, account());
    assert.deepEqual(list.rows.map((r) => [r.employeeId, r.accountNumber, r.ifsc, r.amount]), [["E1", "50100012344321", "HDFC0000001", R(31690)], ["E2", "00012341234", "SBIN0001234", R(19008.84)]]);
    assert.equal(list.total, R(50698.84));
    assert.deepEqual(list.problems.map((p) => p.employeeId), ["E3", "E4"]);
    assert.deepEqual(list.warnings.map((w) => w.employeeId), ["E2"]);
    const table = bankTransferTable(list, "50200099991111");
    assert.deepEqual(table.rows[0], ["50200099991111", "HDFC0001234", "Asha Rao", "50100012344321", "HDFC0000001", "HDFC Bank", 31690, "Salary Dec 2026", "E1"]);
  });

  test("approved runs only; the preview shows only the last 4 digits; the CSV export is recorded without numbers", async () => {
    const run = { _id: oid(), company: { _id: oid(), name: "Acme" }, month: "2026-12", status: "calculated" };
    mock.method(PayrollRun, "findById", () => chain(run));
    await assert.rejects(reports.bankTransfer(String(run._id), { _id: oid() }), (e) => e.statusCode === 409 && /once the run is approved/.test(e.message));

    run.status = "approved";
    mock.method(CompanyBankAccount, "find", () => chain([account({ isPrimary: true, accountNumberEncrypted: encryptSecret("50200099991111") })]));
    mock.method(PayrollEntry, "find", () => chain([a]));
    mock.method(Employee, "find", () => chain([{ _id: a.employee, bank: { accountHolderName: "Asha Rao", bankName: "HDFC Bank", ifscCode: "HDFC0000001", accountNumber: encrypt("50100012344321") } }]));
    let pushed = null;
    mock.method(PayrollRun, "updateOne", async (f, u) => {
      pushed = u;
      return {};
    });
    const preview = await reports.bankTransfer(String(run._id), { _id: oid() });
    assert.equal(preview.rows[0].accountLast4, "4321");
    assert.doesNotMatch(JSON.stringify(preview), /50100012344321|50200099991111/);
    assert.equal(pushed, null);

    const file = await reports.bankTransfer(String(run._id), { _id: oid() }, { csv: true });
    assert.equal(file.rows[0][0], "50200099991111");
    assert.equal(file.rows[0][3], "50100012344321");
    assert.equal(file.fileName, "bank-transfer-Acme-2026-12.csv");
    assert.equal(pushed.$push.history.action, "bank_list_exported");
    assert.doesNotMatch(JSON.stringify(pushed), /5010|5020|31690/);
  });

  test("routes: reports for payroll and salary viewers, the bank list for payroll.manage / payroll.approve", () => {
    const routes = fs.readFileSync(new URL("../src/routes/index.js", import.meta.url), "utf8");
    assert.match(routes, /const viewPayrollReports = requireAnyPermission\("salary\.read", "payroll\.manage", "payroll\.approve"\);/);
    assert.match(routes, /r\.get\("\/payroll\/runs\/:runId\/reports\/register", protect, viewPayrollReports,/);
    assert.match(routes, /r\.get\("\/payroll\/runs\/:runId\/reports\/statutory", protect, viewPayrollReports,/);
    assert.match(routes, /r\.get\("\/payroll\/runs\/:runId\/reports\/bank-transfer", protect, requireAnyPermission\("payroll\.manage", "payroll\.approve"\),/);
  });
});
