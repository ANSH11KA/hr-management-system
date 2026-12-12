// Simple payroll mode: a fixed monthly salary less unpaid leave, no
// statutory deductions; absences deducted only when the company says so;
// approval refused if either setting changed after the calculation; a
// salary slip that says plainly no statutory deductions are applied.
import { afterEach, beforeEach, describe, mock, test } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import { calculatePayslip, reconciles } from "../src/modules/payroll/services/payrollEngine.js";
import { effectiveSettings, normalisePayrollSettings, runSettingsOf, settingsChanges, SIMPLE_MODE_NOTE } from "../src/modules/payroll/services/payrollSettingsRules.js";
import { approvalCheck, lopInputOf } from "../src/modules/payroll/services/runRules.js";
import { payslipView } from "../src/modules/payroll/services/payslipView.js";
import { renderPayslipPdf } from "../src/modules/payroll/services/payslipPdf.js";
import { DEFAULT_COMPONENTS } from "../src/modules/payroll/services/componentRules.js";
import { SEED_RULES } from "../src/modules/payroll/services/statutoryRules.js";
import * as runs from "../src/modules/payroll/services/runService.js";
import * as settingsService from "../src/modules/payroll/services/payrollSettingsService.js";
import PayrollRun from "../src/modules/payroll/models/PayrollRun.js";
import PayrollEntry from "../src/modules/payroll/models/PayrollEntry.js";
import PayrollSettings from "../src/modules/payroll/models/PayrollSettings.js";
import SalaryComponent from "../src/modules/payroll/models/SalaryComponent.js";
import SalaryAssignment from "../src/modules/payroll/models/SalaryAssignment.js";
import StatutoryRule from "../src/modules/payroll/models/StatutoryRule.js";
import Company from "../src/modules/organization/models/Company.js";
import Employee from "../src/modules/employees/models/Employee.js";
import Location from "../src/modules/organization/models/Location.js";
import Notification from "../src/modules/notifications/models/Notification.js";
import Permission from "../src/modules/users/models/Permission.js";

const oid = () => new mongoose.Types.ObjectId();
const R = (rupees) => Math.round(rupees * 100);
const chain = (value) => {
  const q = {};
  for (const m of ["select", "populate", "lean", "sort", "session", "limit"]) q[m] = () => q;
  q.then = (resolve, reject) => Promise.resolve(value).then(resolve, reject);
  return q;
};

beforeEach(() => {
  mock.method(Permission, "findOne", () => chain(null));
  mock.method(Notification, "insertMany", async (items) => items);
});
afterEach(() => mock.restoreAll());

const ruleOf = (kind, stateKey = "") => SEED_RULES.find((r) => r.kind === kind && (r.stateKey || "") === stateKey)?.params || null;
const SEED_RULES_FOR_TEST = { PF: ruleOf("PF"), ESI: ruleOf("ESI"), PT: ruleOf("PT", "karnataka"), LWF: ruleOf("LWF", "karnataka") };
const components = new Map(DEFAULT_COMPONENTS.map((c) => [c.code, c]));
// ₹30,000 a month: Basic 100% plus the ₹0 remainder line the structure rules require.
const assignment = { earnings: [{ code: "BASIC", name: "Basic", amount: R(30000) }, { code: "SPECIAL", name: "Special Allowance", amount: 0 }], lines: [] };
const SIMPLE = runSettingsOf({ ...effectiveSettings(null), mode: "simple" });
const pay = (extra = {}) =>
  calculatePayslip({
    month: "2026-11",
    settings: SIMPLE,
    employee: { joiningDate: "2020-01-01", lastWorkingDate: null, gender: "female", workState: "", pfApplicable: false, esiApplicable: false, ...extra.employee },
    assignment,
    components,
    attendance: extra.attendance || {},
    rules: SEED_RULES_FOR_TEST,
    oneOffs: extra.oneOffs || [],
    tds: extra.tds || 0,
  });

describe("settings", () => {
  test("mode and deductAbsences: checked, default statutory and off, recorded as changes", () => {
    assert.deepEqual(normalisePayrollSettings({ mode: "simple", deductAbsences: true }), { errors: {}, values: { mode: "simple", deductAbsences: true } });
    const bad = normalisePayrollSettings({ mode: "easy", deductAbsences: "yes" });
    assert.deepEqual(Object.keys(bad.errors).sort(), ["deductAbsences", "mode"]);
    assert.equal(effectiveSettings(null).mode, "statutory");
    assert.equal(effectiveSettings(null).deductAbsences, false);
    assert.equal(effectiveSettings({ mode: "nonsense" }).mode, "statutory");
    assert.deepEqual(settingsChanges(effectiveSettings(null), { ...effectiveSettings(null), mode: "simple" }), [{ field: "mode", from: "statutory", to: "simple" }]);
  });

  test("simple mode always uses calendar days and whole rupees, whatever is saved", () => {
    const saved = { ...effectiveSettings({ prorationBasis: "26", rounding: { mode: "none", step: 1 } }), mode: "simple" };
    assert.deepEqual(runSettingsOf(saved).prorationBasis, "calendar");
    assert.deepEqual(runSettingsOf(saved).rounding, { mode: "half_up", step: 100 });
    assert.equal(runSettingsOf({ ...saved, mode: "statutory" }).prorationBasis, "26");
  });

  test("switching the mode is saved with who changed it", async () => {
    mock.method(Company, "findById", () => chain({ _id: oid(), name: "Acme" }));
    mock.method(PayrollSettings, "findOne", () => chain(null));
    let update = null;
    mock.method(PayrollSettings, "updateOne", async (f, u) => {
      update = u;
      return {};
    });
    const user = { _id: oid() };
    const out = await settingsService.savePayrollSettings(String(oid()), { mode: "simple" }, user);
    assert.equal(out.settings.mode, "simple");
    assert.deepEqual(update.$push.history.changes, [{ field: "mode", from: "statutory", to: "simple" }]);
    assert.equal(update.$push.history.by, user._id);
  });
});

describe("the calculation in simple mode", () => {
  test("per-day rate = monthly ÷ calendar days; unpaid leave (half days as half) deducted; whole rupees", () => {
    const r = pay({ attendance: { lopDays: 3.5 } });
    assert.equal(r.days.basis, 30);
    assert.equal(r.days.paid, 26.5);
    assert.equal(r.deductions.find((d) => d.code === "LOP").amount, R(3500));
    assert.equal(r.net, R(26500));
    assert.equal(r.mode, "simple");
    assert.ok(reconciles(r));
    // February 2027: 28 days; 1 day = 30000/28 = 1071.43 -> ₹1,071.
    const feb = calculatePayslip({ month: "2027-02", settings: SIMPLE, employee: { joiningDate: "2020-01-01" }, assignment, components, attendance: { lopDays: 1 }, rules: {} });
    assert.equal(feb.deductions.find((d) => d.code === "LOP").amount, R(1071));
    assert.equal(feb.net % 100, 0);
  });

  test("no PF, ESI, PT, LWF or TDS, even with rules, a state and the employee marked PF / ESI; a warning instead", () => {
    const r = pay({ employee: { workState: "Karnataka", pfApplicable: true, esiApplicable: true }, tds: R(1000) });
    assert.deepEqual(r.deductions, []);
    assert.deepEqual(r.employer, []);
    assert.equal(r.net, R(30000));
    assert.deepEqual(r.flags.map((f) => [f.level, f.code]), [["warning", "simple_mode_statutory"]]);
    assert.match(r.flags[0].message, /PF and ESI/);
  });

  test("no work state is not a blocking issue", () => {
    const r = pay();
    assert.equal(r.flags.filter((f) => f.level === "blocking").length, 0);
  });

  test("joined or left mid-month: paid for the days employed", () => {
    assert.equal(pay({ employee: { joiningDate: "2026-11-16" } }).net, R(15000));
    assert.equal(pay({ employee: { lastWorkingDate: "2026-11-20" } }).net, R(20000));
  });

  test("manual additions and deductions with a note still apply", () => {
    const r = pay({ oneOffs: [{ kind: "adjustment", amount: R(500), reason: "Festival advance returned" }, { kind: "other_deduction", amount: R(300), reason: "Canteen" }] });
    assert.equal(r.net, R(30200));
    assert.ok(reconciles(r));
  });

  test("statutory mode is unchanged: PT still deducted in Karnataka", () => {
    const r = calculatePayslip({ month: "2026-11", settings: effectiveSettings(null), employee: { joiningDate: "2020-01-01", workState: "Karnataka", gender: "male" }, assignment, components, rules: SEED_RULES_FOR_TEST });
    assert.ok(r.deductions.some((d) => d.code === "PT"));
    assert.equal(r.mode, "statutory");
  });
});

describe("absences", () => {
  const feed = {
    leaveLopDays: 2.5,
    absentDays: 1,
    halfDayLopDays: 0.5,
    lopDays: 4,
    days: [
      { date: "2026-11-03", days: 1, reason: "unpaid_leave" },
      { date: "2026-11-04", days: 1, reason: "absent" },
      { date: "2026-11-05", days: 0.5, reason: "half_day" },
      { date: "2026-11-06", days: 1.5, reason: "unpaid_leave" },
    ],
  };

  test("off (the default): only unpaid leave is deducted; absences are kept as 'not deducted'", () => {
    const a = lopInputOf(feed);
    assert.equal(a.lopDays, 2.5);
    assert.equal(a.notDeductedDays, 1.5);
    assert.equal(a.absencesDeducted, false);
    assert.deepEqual(a.lopDates.map((d) => d.reason), ["unpaid_leave", "unpaid_leave"]);
    assert.deepEqual(a.notDeductedDates.map((d) => d.date), ["2026-11-04", "2026-11-05"]);
  });

  test("on: absences and missing halves are deducted too", () => {
    const a = lopInputOf(feed, true);
    assert.equal(a.lopDays, 4);
    assert.equal(a.notDeductedDays, 0);
    assert.equal(a.lopDates.length, 4);
  });

  test("a feed with no breakdown is taken as it is", () => {
    assert.equal(lopInputOf({ lopDays: 2 }).lopDays, 2);
  });
});

describe("approval", () => {
  const run = (settings) => ({ status: "under_review", createdBy: oid(), preparers: [], totals: { blocking: 0 }, snapshot: { settings, rules: [] } });
  const check = (settings, now) => approvalCheck({ run: run(settings), user: { _id: oid() }, allowUnverified: false, current: new Map(), settings: now });

  test("a simple-mode run has no statutory rules to verify", () => {
    assert.deepEqual(check({ mode: "simple", deductAbsences: false }, { mode: "simple", deductAbsences: false }), []);
  });

  test("refused when the mode or the absences setting changed since the calculation", () => {
    assert.throws(() => check({ mode: "simple", deductAbsences: false }, { mode: "statutory", deductAbsences: false }), (e) => e.statusCode === 409 && /mode changed to statutory.*Recalculate/.test(e.message));
    assert.throws(() => check({ mode: "simple", deductAbsences: false }, { mode: "simple", deductAbsences: true }), (e) => e.statusCode === 409 && /absences changed/.test(e.message));
  });

  test("a run calculated before these settings (statutory, absences deducted) must be recalculated once", () => {
    assert.throws(() => check({ prorationBasis: "calendar" }, { mode: "statutory", deductAbsences: false }), (e) => e.statusCode === 409);
    assert.deepEqual(check({ prorationBasis: "calendar" }, { mode: "statutory", deductAbsences: true }), []);
  });
});

describe("running a month in simple mode", () => {
  test("reads no statutory rules (so none are created); absences not deducted are kept on the entry", async () => {
    const company = oid();
    const user = { _id: oid() };
    const emp = { _id: oid(), employeeId: "E1", user: { _id: oid(), name: "A" }, company, locationId: null, joiningDate: new Date("2020-01-01"), statutory: { pfApplicable: true }, personal: { firstName: "Asha" }, bank: {}, employment: {} };
    const writes = {};
    mock.method(PayrollRun, "findOneAndUpdate", (filter, update) => {
      if (update.$set?.calculatingSince instanceof Date) return chain({ _id: oid(), company, month: "2026-11", status: "draft", createdBy: user._id, preparers: [user._id], calculatingSince: update.$set.calculatingSince });
      writes.run = update;
      return chain({ status: "calculated", ...update.$set });
    });
    mock.method(PayrollRun, "updateOne", async () => ({}));
    mock.method(PayrollSettings, "findOne", () => chain({ mode: "simple", prorationBasis: "26" }));
    mock.method(Company, "findById", () => chain({ _id: company, name: "Acme" }));
    const ruleReads = mock.method(StatutoryRule, "find", () => chain([]));
    mock.method(SalaryComponent, "find", () => chain(DEFAULT_COMPONENTS.map((c) => ({ ...c, _id: oid() }))));
    mock.method(Employee, "find", () => chain([emp]));
    mock.method(Location, "find", () => chain([]));
    mock.method(runs.runInputs, "lop", async () => new Map([[String(emp._id), { leaveLopDays: 1, absentDays: 2, halfDayLopDays: 0, lopDays: 3, days: [{ date: "2026-11-02", days: 1, reason: "unpaid_leave" }, { date: "2026-11-03", days: 1, reason: "absent" }, { date: "2026-11-04", days: 1, reason: "absent" }] }]]));
    mock.method(SalaryAssignment, "findOne", () => chain({ _id: oid(), annualCtc: R(360000), monthlyCtc: R(30000), gross: R(30000), effectiveFrom: "2026-04-01", ...assignment }));
    mock.method(PayrollEntry, "find", () => chain([]));
    mock.method(PayrollEntry, "bulkWrite", async (ops) => {
      writes.entries = ops.map((op) => op.updateOne.update.$set);
      return {};
    });
    mock.method(PayrollEntry, "deleteMany", async () => ({}));

    await runs.calculateRun(String(oid()), user);
    assert.equal(ruleReads.mock.callCount(), 0);
    const snap = writes.run.$set.snapshot;
    assert.equal(snap.settings.mode, "simple");
    assert.equal(snap.settings.prorationBasis, "calendar");
    assert.deepEqual(snap.rules, []);
    const [e] = writes.entries;
    assert.equal(e.attendance.lopDays, 1);
    assert.equal(e.attendance.notDeductedDays, 2);
    assert.equal(e.result.deductions.find((d) => d.code === "LOP").amount, R(1000));
    assert.equal(e.result.net, R(29000));
    assert.equal(writes.run.$set.totals.blocking, 0);
  });
});

describe("the salary slip", () => {
  const entry = (mode) => ({
    _id: oid(),
    published: true,
    employeeSnapshot: { name: "Asha Rao", employeeId: "E1", uan: "100200300400", esiApplicable: true, esicNumber: "1234567890", bank: {} },
    result: { ...pay({ attendance: { lopDays: 1 } }), mode },
  });
  const runOf = (mode) => ({ month: "2026-11", paymentDate: "2026-12-01", snapshot: { settings: { mode }, company: { name: "Acme" } } });

  test("simple: 'Salary slip', the plain note, no UAN or ESIC, the days that decide the pay, no ₹0 lines", () => {
    const view = payslipView(runOf("simple"), entry("simple"));
    assert.equal(view.title, "Salary slip for Nov 2026");
    assert.equal(view.note, `${SIMPLE_MODE_NOTE}.`);
    assert.equal(view.note, "No statutory deductions (PF, ESI, professional tax, TDS) are applied.");
    const labels = view.employee.map(([l]) => l);
    assert.ok(!labels.includes("UAN") && !labels.includes("ESIC number"));
    assert.deepEqual(view.days.map(([l]) => l), ["Days in month", "Days employed", "Unpaid leave days", "Days paid"]);
    assert.deepEqual(view.days.map(([, v]) => v), ["30", "30", "1", "29"]);
    assert.deepEqual(view.earnings.map(([l]) => l), ["Basic"]);
  });

  test("statutory payslips are unchanged", () => {
    const view = payslipView(runOf("statutory"), entry("statutory"));
    assert.equal(view.title, "Payslip for Nov 2026");
    assert.equal(view.note, undefined);
    assert.ok(view.employee.some(([l]) => l === "UAN"));
  });

  test("the PDF renders with the note", async () => {
    const pdf = await renderPayslipPdf(payslipView(runOf("simple"), entry("simple")));
    assert.ok(pdf.subarray(0, 5).toString() === "%PDF-");
  });
});

describe("entering a salary in simple mode", () => {
  test("the preview: gross = annual ÷ 12, no PF, ESI or PT even for a PF employee in Karnataka; no rules read", async () => {
    const { breakdownFor } = await import("../src/modules/payroll/services/assignmentService.js");
    const { normaliseTemplate } = await import("../src/modules/payroll/services/structureRules.js");
    const withIds = DEFAULT_COMPONENTS.map((c) => ({ ...c, _id: oid() }));
    const template = normaliseTemplate({ name: "Simple", lines: [{ code: "BASIC", rate: "100" }, { code: "SPECIAL" }] }, withIds);
    mock.method(SalaryComponent, "find", () => chain(DEFAULT_COMPONENTS.map((c) => ({ ...c, _id: oid() }))));
    mock.method(PayrollSettings, "findOne", () => chain({ mode: "simple" }));
    const ruleReads = mock.method(StatutoryRule, "find", () => chain([]));
    const { breakdown, basis } = await breakdownFor({
      employee: { workState: "Karnataka", statutory: { pfApplicable: true }, personal: { gender: "male" } },
      template: { ...template, company: oid() },
      annualCtc: R(360000),
      effectiveFrom: "2026-11-01",
    });
    assert.equal(breakdown.gross, R(30000));
    assert.equal(breakdown.estimatedNet, R(30000));
    assert.deepEqual(breakdown.deductions, []);
    assert.deepEqual(breakdown.employer, []);
    assert.match(breakdown.notes[0], /No statutory deductions/);
    assert.deepEqual(basis.rules, []);
    assert.equal(ruleReads.mock.callCount(), 0);
  });
});
