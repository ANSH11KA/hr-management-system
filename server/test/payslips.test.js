// Payslips: built only from the run snapshot and the entry, PDF on demand,
// own payslips only (and only once locked), payroll viewers see any,
// notifications on locking without amounts.
import { afterEach, describe, mock, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import mongoose from "mongoose";

import { amountInWords, payslipFileName, payslipView } from "../src/modules/payroll/services/payslipView.js";
import { renderPayslipPdf } from "../src/modules/payroll/services/payslipPdf.js";
import * as payslips from "../src/modules/payroll/services/payslipService.js";
import { buildEmail } from "../src/modules/notifications/services/emailChannel.js";
import { categoryOf } from "../src/modules/notifications/services/notificationCategories.js";
import { DEFAULT_ROLE_PERMISSIONS } from "../src/modules/users/permissionDefaults.js";
import PayrollRun from "../src/modules/payroll/models/PayrollRun.js";
import PayrollEntry from "../src/modules/payroll/models/PayrollEntry.js";
import Company from "../src/modules/organization/models/Company.js";
import Notification from "../src/modules/notifications/models/Notification.js";
import Permission from "../src/modules/users/models/Permission.js";
import { routeSource } from "./helpers/routeSource.js";

const oid = () => new mongoose.Types.ObjectId();
const R = (rupees) => Math.round(rupees * 100);
const chain = (value) => {
  const q = {};
  for (const m of ["select", "populate", "lean", "sort", "session", "limit"]) q[m] = () => q;
  q.then = (resolve, reject) => Promise.resolve(value).then(resolve, reject);
  return q;
};

const run = {
  _id: oid(),
  company: oid(),
  month: "2026-11",
  paymentDate: "2026-12-01",
  snapshot: { company: { name: "Acme", legalName: "Acme Pvt Ltd", address: "1 MG Road, Bengaluru, Karnataka 560001" } },
};
const employeeId = oid();
const entry = {
  _id: oid(),
  run: run._id,
  employee: employeeId,
  month: "2026-11",
  published: true,
  employeeSnapshot: {
    employeeId: "E1",
    name: "Asha Rao",
    designation: "Engineer",
    department: "Engineering",
    location: "Bengaluru",
    state: "Karnataka",
    joiningDate: "2020-01-01",
    uan: "100200300400",
    esiApplicable: false,
    esicNumber: "",
    bank: { bankName: "HDFC Bank", accountLast4: "4321" },
  },
  result: {
    days: { working: 21, paid: 28, leave: 2, lop: 2 },
    earnings: [
      { code: "BASIC", name: "Basic", amount: R(24100) },
      { code: "HRA", name: "HRA", amount: R(9640) },
    ],
    deductions: [
      { code: "LOP", name: "Loss of Pay (2 days)", amount: R(2250) },
      { code: "PF", name: "Provident Fund", amount: R(1800) },
    ],
    gross: R(33740),
    totalDeductions: R(4050),
    net: R(29690),
  },
};

afterEach(() => mock.restoreAll());

describe("the payslip", () => {
  test("amount in words, Indian numbering", () => {
    assert.equal(amountInWords(R(29690)), "Rupees Twenty Nine Thousand Six Hundred Ninety Only");
    assert.equal(amountInWords(1234567850), "Rupees One Crore Twenty Three Lakh Forty Five Thousand Six Hundred Seventy Eight and Fifty Paise Only");
    assert.equal(amountInWords(0), "Rupees Zero Only");
  });

  test("everything comes from the run snapshot and the entry: company, employee, month, days, lines, totals, pay date", () => {
    const view = payslipView(run, entry);
    assert.equal(view.title, "Payslip for Nov 2026");
    assert.deepEqual(view.company, { name: "Acme Pvt Ltd", address: "1 MG Road, Bengaluru, Karnataka 560001" });
    assert.deepEqual(Object.fromEntries(view.employee), {
      "Employee name": "Asha Rao",
      "Employee ID": "E1",
      Designation: "Engineer",
      Department: "Engineering",
      Location: "Bengaluru, Karnataka",
      "Date of joining": "2020-01-01",
      UAN: "100200300400",
      "ESIC number": "-",
      Bank: "HDFC Bank, A/c ending 4321",
    });
    assert.deepEqual(Object.fromEntries(view.days), { "Working days": "21", "Paid days": "28", "Leave days": "2", "LOP days": "2" });
    assert.deepEqual(view.earnings, [["Basic", "₹24,100.00"], ["HRA", "₹9,640.00"]]);
    assert.deepEqual(view.deductions, [["Loss of Pay (2 days)", "₹2,250.00"], ["Provident Fund", "₹1,800.00"]]);
    assert.equal(view.gross, "₹33,740.00");
    assert.equal(view.totalDeductions, "₹4,050.00");
    assert.equal(view.net, "₹29,690.00");
    assert.equal(view.paymentDate, "2026-12-01");
    assert.equal(view.final, true);
    assert.equal(payslipFileName(run, entry), "payslip-2026-11-E1.pdf");
    assert.match(payslipView(run, { ...entry, published: false }).footer, /^NOT FINAL/);
  });

  test("renders a PDF in memory", async () => {
    const buffer = await renderPayslipPdf(payslipView(run, entry));
    assert.equal(buffer.subarray(0, 5).toString(), "%PDF-");
    assert.ok(buffer.length > 1500);
  });
});

describe("access", () => {
  const me = { _id: employeeId };
  const setup = (stored) => {
    mock.method(PayrollEntry, "findById", () => chain(stored));
    mock.method(PayrollRun, "findById", () => chain(run));
  };

  test("an employee downloads their own payslip once the run is locked", async () => {
    setup(entry);
    const out = await payslips.payslipPdf(String(entry._id), { employee: me, own: true });
    assert.equal(out.buffer.subarray(0, 5).toString(), "%PDF-");
  });

  test("not before it is locked, and never someone else's (both look like not found)", async () => {
    setup({ ...entry, published: false });
    await assert.rejects(payslips.payslipPdf(String(entry._id), { employee: me, own: true }), (e) => e.statusCode === 404);
    setup(entry);
    await assert.rejects(payslips.payslipPdf(String(entry._id), { employee: { _id: oid() }, own: true }), (e) => e.statusCode === 404);
  });

  test("any payslip needs salary.read, payroll.manage or payroll.approve; employees and managers have none by default", async () => {
    setup({ ...entry, published: false });
    await assert.rejects(payslips.payslipPdf(String(entry._id), { employee: { _id: oid() }, permissions: ["payslip.own.read", "employee.read"] }), (e) => e.statusCode === 403);
    for (const code of ["salary.read", "payroll.manage", "payroll.approve"]) {
      const out = await payslips.payslipPdf(String(entry._id), { employee: null, permissions: [code] });
      assert.ok(out.buffer.length > 0, code);
    }
    for (const role of ["hr", "manager", "employee"]) assert.equal(payslips.canSeeAnyPayslip(DEFAULT_ROLE_PERMISSIONS[role]), false, role);
  });

  test("own list: only locked payslips, newest first", async () => {
    let filter = null;
    mock.method(PayrollEntry, "find", (f) => {
      filter = f;
      return chain([entry]);
    });
    mock.method(PayrollRun, "find", () => chain([run]));
    const out = await payslips.myPayslips(me);
    assert.deepEqual(filter, { employee: me._id, published: true });
    assert.deepEqual(out.payslips[0], { _id: entry._id, month: "2026-11", monthLabel: "Nov 2026", final: true, company: "Acme", paymentDate: "2026-12-01", gross: R(33740), totalDeductions: R(4050), net: R(29690), simple: false });
  });

  test("routes: own with payslip.own.read; any with a payroll permission", () => {
    const routes = routeSource();
    assert.match(routes, /r\.get\("\/payslips\/me\/:entryId\/pdf", protect, requirePermission\("payslip\.own\.read"\), requireEmployeeProfile,/);
    assert.match(routes, /const viewAnyPayslip = requireAnyPermission\("salary\.read", "payroll\.manage", "payroll\.approve"\);/);
    assert.match(routes, /r\.get\("\/payroll\/payslips\/:entryId\/pdf", protect, viewAnyPayslip,/);
  });
});

describe("notifications on locking", () => {
  test("each employee: payslip available, no amounts; the payroll team: processed", async () => {
    const user = oid();
    mock.method(PayrollEntry, "find", () => chain([{ employee: { user } }]));
    mock.method(Company, "findById", () => chain({ name: "Acme" }));
    mock.method(Permission, "findOne", () => chain(null));
    let sent = [];
    mock.method(Notification, "insertMany", async (items) => {
      sent = items;
      return items;
    });
    const out = await payslips.notifyLocked(run, { _id: oid() });
    assert.deepEqual(out, { employees: 1, team: 0 });
    assert.equal(sent[0].type, "PAYSLIP_AVAILABLE");
    assert.equal(sent[0].category, "payslip");
    assert.equal(sent[0].message, "Your payslip for Nov 2026 is available.");
    assert.doesNotMatch(JSON.stringify(sent), /₹|\d{3,}\.\d{2}/);
    const email = buildEmail({ type: "PAYSLIP_AVAILABLE", category: categoryOf("PAYSLIP_AVAILABLE"), title: sent[0].title, message: sent[0].message, link: sent[0].link }, { origin: "https://hr.example" });
    assert.match(email.text, /no amounts or attachments/);
    assert.doesNotMatch(email.text, /Nov 2026.*₹/);
  });
});
