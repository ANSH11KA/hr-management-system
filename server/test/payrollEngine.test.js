// The payroll calculation, with worked examples and exact expected
// amounts: full month, LOP, mid-month joiner and leaver on each proration
// basis, ESI, LWF month, one-off lines and carry-overs, rounding to the
// paisa, flags; every payslip reconciles.
import { describe, test } from "node:test";
import assert from "node:assert/strict";

import { calculatePayslip, employmentDays, reconciles } from "../src/modules/payroll/services/payrollEngine.js";
import { DEFAULT_COMPONENTS } from "../src/modules/payroll/services/componentRules.js";
import { SEED_RULES } from "../src/modules/payroll/services/statutoryRules.js";

const R = (rupees) => Math.round(rupees * 100);
const components = new Map(DEFAULT_COMPONENTS.map((c) => [c.code, c]));
const rule = (kind, state = "") => SEED_RULES.find((r) => r.kind === kind && r.stateKey === state)?.params || null;
const structure = (pairs) => ({ earnings: pairs.map(([code, rupees]) => ({ code, name: code, amount: R(rupees) })), lines: [] });
// The ₹6,00,000 split (salaryStructures.test.js) and the ₹2,40,000 one.
const ctc6L = structure([["BASIC", 24100], ["HRA", 9640], ["CONVEYANCE", 1600], ["SPECIAL", 12860]]);
const ctc24 = structure([["BASIC", 9154], ["HRA", 3662], ["CONVEYANCE", 1600], ["SPECIAL", 3891]]);
const settings = { prorationBasis: "calendar", rounding: { mode: "half_up", step: 100 } };
const employee = { joiningDate: "2020-01-01", lastWorkingDate: null, gender: "male", workState: "Karnataka", pfApplicable: true, esiApplicable: false };
const rules = { PF: rule("PF"), ESI: rule("ESI"), PT: rule("PT", "karnataka"), LWF: rule("LWF", "karnataka") };
const run = (extra = {}) => calculatePayslip({ month: "2026-05", settings, employee, assignment: ctc6L, components, rules, ...extra });
const amounts = (lines) => Object.fromEntries(lines.map((l) => [l.code, l.amount]));

describe("days", () => {
  test("calendar basis: the month's days; a joiner on the 16th of May has 16", () => {
    assert.deepEqual(employmentDays({ month: "2026-05", joiningDate: "2026-05-16", prorationBasis: "calendar" }).employed, 16);
    assert.equal(employmentDays({ month: "2026-02", joiningDate: "2020-01-01", prorationBasis: "calendar" }).basis, 28);
  });
  test("fixed basis: the basis less the calendar days outside employment", () => {
    assert.equal(employmentDays({ month: "2026-05", joiningDate: "2026-05-16", prorationBasis: "26" }).employed, 11);
    assert.equal(employmentDays({ month: "2026-06", joiningDate: "2020-01-01", lastWorkingDate: "2026-06-20", prorationBasis: "30" }).employed, 20);
    assert.equal(employmentDays({ month: "2026-05", joiningDate: "2026-05-30", prorationBasis: "26" }).employed, 0);
    assert.equal(employmentDays({ month: "2026-05", joiningDate: "2026-06-01", prorationBasis: "calendar" }).employed, 0);
  });
});

describe("worked examples", () => {
  test("full month: gross ₹48,200; PF ₹1,800 (ceiling); PT ₹200 (Karnataka); net ₹46,200", () => {
    const slip = run();
    assert.equal(slip.gross, R(48200));
    assert.deepEqual(amounts(slip.deductions), { PF: R(1800), PT: R(200) });
    assert.deepEqual(amounts(slip.employer), { EMPLOYER_PF: R(1800) });
    assert.equal(slip.net, R(46200));
    assert.deepEqual(slip.days, { monthDays: 31, basis: 31, employed: 31, lop: 0, paid: 31, working: null, leave: null, paidLeave: null });
    assert.deepEqual(slip.flags, []);
  });

  test("2 days LOP in May: LOP ₹3,110 (1,555 + 622 + 103 + 830); PF still on the ceiling; net ₹43,090", () => {
    const slip = run({ attendance: { lopDays: 2, workingDays: 21, leaveDays: 1, paidLeaveDays: 1 } });
    assert.equal(slip.gross, R(48200));
    assert.deepEqual(amounts(slip.deductions), { LOP: R(3110), PF: R(1800), PT: R(200) });
    assert.equal(slip.deductions[0].name, "Loss of Pay (2 days)");
    assert.equal(slip.net, R(43090));
    assert.equal(slip.days.paid, 29);
    assert.equal(slip.days.working, 21);
  });

  test("mid-month joiner (16 May, calendar basis): Basic ₹12,439, gross ₹24,877; PF 12% of ₹12,439 = ₹1,493 (below the ceiling); no PT under ₹25,000", () => {
    const slip = run({ employee: { ...employee, joiningDate: "2026-05-16" } });
    assert.deepEqual(amounts(slip.earnings), { BASIC: R(12439), HRA: R(4975), CONVEYANCE: R(826), SPECIAL: R(6637) });
    assert.equal(slip.gross, R(24877));
    assert.deepEqual(amounts(slip.deductions), { PF: R(1493) });
    assert.equal(slip.net, R(23384));
  });

  test("same joiner on a 26-day basis: 11 paid days, Basic ₹10,196, gross ₹20,392, net ₹19,168", () => {
    const slip = run({ settings: { ...settings, prorationBasis: "26" }, employee: { ...employee, joiningDate: "2026-05-16" } });
    assert.equal(slip.days.employed, 11);
    assert.equal(amounts(slip.earnings).BASIC, R(10196));
    assert.equal(slip.gross, R(20392));
    assert.equal(slip.net, R(19168));
  });

  test("leaver on 20 June, 30-day basis, 1.5 days LOP: gross ₹32,134, LOP ₹2,410, PF on ₹14,862 = ₹1,783, net ₹27,741", () => {
    const slip = run({ month: "2026-06", settings: { ...settings, prorationBasis: "30" }, employee: { ...employee, lastWorkingDate: "2026-06-20" }, attendance: { lopDays: 1.5 } });
    assert.equal(slip.days.paid, 18.5);
    assert.equal(slip.gross, R(32134));
    assert.deepEqual(amounts(slip.deductions), { LOP: R(2410), PF: R(1783), PT: R(200) });
    assert.equal(slip.statutory.pf.wage, R(14862));
    assert.equal(slip.net, R(27741));
  });

  test("ESI and the LWF month (December, Karnataka): ESI ₹138 / ₹595, LWF ₹50 / ₹100, net ₹17,021", () => {
    const slip = run({ month: "2026-12", assignment: ctc24, employee: { ...employee, esiApplicable: true } });
    assert.equal(slip.gross, R(18307));
    assert.deepEqual(amounts(slip.deductions), { PF: R(1098), ESI: R(138), LWF: R(50) });
    assert.deepEqual(amounts(slip.employer), { EMPLOYER_PF: R(1098), EMPLOYER_ESI: R(595), EMPLOYER_LWF: R(100) });
    assert.equal(slip.net, R(17021));
  });

  test("ESI coverage is by the full-month wage: a ₹22,000 structure has no ESI even with LOP", () => {
    const slip = run({ assignment: structure([["BASIC", 11000], ["SPECIAL", 11000]]), employee: { ...employee, esiApplicable: true }, attendance: { lopDays: 10 } });
    assert.equal(slip.statutory.esi, null);
    assert.ok(!slip.deductions.some((d) => d.code === "ESI"));
  });

  test("one-offs, TDS and a carry-over: bonus and arrears count for PT, a reimbursement doesn't; gross ₹55,955, deductions ₹5,300, net ₹50,655", () => {
    const slip = run({
      oneOffs: [
        { kind: "bonus", amount: R(5000), reason: "Q1" },
        { kind: "reimbursement", amount: R(1200), reason: "Travel" },
        { kind: "other_deduction", amount: R(500), reason: "Canteen" },
        { kind: "adjustment", amount: -R(300), reason: "Advance" },
      ],
      tds: R(2500),
      carryOvers: [{ amount: R(1555), label: "Arrears: 14 Apr regularised" }],
    });
    assert.deepEqual(amounts(slip.earnings), { BASIC: R(24100), HRA: R(9640), CONVEYANCE: R(1600), SPECIAL: R(12860), BONUS: R(5000), REIMBURSEMENT: R(1200), ARREARS: R(1555) });
    assert.equal(slip.earnings.find((e) => e.code === "BONUS").name, "Bonus / Incentive: Q1");
    assert.deepEqual(amounts(slip.deductions), { OTHER_DEDUCTIONS: R(500), ADJUSTMENT: R(300), PF: R(1800), PT: R(200), TDS: R(2500) });
    assert.equal(slip.statutory.pt.wage, R(54755));
    assert.equal(slip.gross, R(55955));
    assert.equal(slip.totalDeductions, R(5300));
    assert.equal(slip.net, R(50655));
  });

  test("rounding to the paisa: LOP ₹3,109.69, net ₹43,090.31", () => {
    const slip = run({ settings: { ...settings, rounding: { mode: "none", step: 1 } }, attendance: { lopDays: 2 } });
    assert.equal(amounts(slip.deductions).LOP, 310969);
    assert.equal(slip.net, 4309031);
  });

  test("a recovery carry-over is a deduction", () => {
    const slip = run({ carryOvers: [{ amount: -R(1555), label: "Recovery: 14 Apr marked absent" }] });
    assert.equal(amounts(slip.deductions).RECOVERY, R(1555));
    assert.equal(slip.net, R(46200 - 1555));
  });
});

describe("flags", () => {
  test("no work state: blocking, no PT or LWF guessed", () => {
    const slip = run({ employee: { ...employee, workState: "" } });
    assert.deepEqual(slip.flags.map((f) => [f.level, f.code]), [["blocking", "no_state"]]);
    assert.ok(!slip.deductions.some((d) => d.code === "PT"));
  });
  test("a state without a PT rule: a warning, none deducted", () => {
    const slip = run({ employee: { ...employee, workState: "Kerala" }, rules: { ...rules, PT: null, LWF: null } });
    assert.deepEqual(slip.flags.map((f) => [f.level, f.code]), [["warning", "no_pt_rule"]]);
  });
  test("PF applicable without a PF rule, and deductions above earnings: blocking", () => {
    const slip = run({ rules: { ...rules, PF: null }, tds: R(60000) });
    assert.deepEqual(slip.flags.map((f) => f.code).sort(), ["negative_net", "no_pf_rule"]);
  });
  test("within the ESI limit but not marked ESI-applicable: a warning", () => {
    assert.ok(run({ assignment: ctc24 }).flags.some((f) => f.code === "esi_not_registered" && f.level === "warning"));
  });
});

describe("reconciliation", () => {
  test("every example reconciles exactly in whole paise", () => {
    const slips = [
      run(),
      run({ attendance: { lopDays: 7.5 } }),
      run({ settings: { ...settings, rounding: { mode: "none", step: 1 } }, attendance: { lopDays: 3.5 } }),
      run({ settings: { prorationBasis: "30", rounding: { mode: "down", step: 100 } }, employee: { ...employee, joiningDate: "2026-05-09" } }),
      run({ month: "2027-02", assignment: ctc24, employee: { ...employee, esiApplicable: true } }),
    ];
    for (const slip of slips) assert.ok(reconciles(slip));
    assert.equal(reconciles({ ...slips[0], net: slips[0].net + 1 }), false);
  });
});
