// Salary structures and assignments: template rules, the CTC split
// (worked examples), revisions closing the old record, salary out of the
// employee screens, the proposal plan.
import { afterEach, describe, mock, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import mongoose from "mongoose";

import { computeBreakdown, earningsForGross, normaliseTemplate } from "../src/modules/payroll/services/structureRules.js";
import { DEFAULT_COMPONENTS } from "../src/modules/payroll/services/componentRules.js";
import { SEED_RULES } from "../src/modules/payroll/services/statutoryRules.js";
import { planProposal } from "../src/modules/payroll/services/proposalRules.js";
import * as assignments from "../src/modules/payroll/services/assignmentService.js";
import SalaryComponent from "../src/modules/payroll/models/SalaryComponent.js";
import StatutoryRule from "../src/modules/payroll/models/StatutoryRule.js";
import PayrollSettings from "../src/modules/payroll/models/PayrollSettings.js";
import { payrollLock } from "../src/modules/payroll/services/payrollLock.js";
import Employee from "../src/modules/employees/models/Employee.js";
import Location from "../src/modules/organization/models/Location.js";
import SalaryAssignment from "../src/modules/payroll/models/SalaryAssignment.js";
import SalaryTemplate from "../src/modules/payroll/models/SalaryTemplate.js";

const oid = () => new mongoose.Types.ObjectId();
const R = (rupees) => Math.round(rupees * 100);
const chain = (value) => {
  const q = {};
  for (const m of ["select", "populate", "lean", "sort", "session"]) q[m] = () => q;
  q.then = (resolve, reject) => Promise.resolve(value).then(resolve, reject);
  return q;
};
const components = DEFAULT_COMPONENTS.map((c) => ({ ...c, _id: oid() }));
const byCode = new Map(components.map((c) => [c.code, c]));
const standard = normaliseTemplate({ name: "Standard", lines: ["BASIC", "HRA", "CONVEYANCE", "SPECIAL"].map((code) => ({ code })) }, components);
const rule = (kind, state = "") => SEED_RULES.find((r) => r.kind === kind && r.stateKey === state.toLowerCase().replace(/[^a-z]/g, "")).params;

afterEach(() => mock.restoreAll());

describe("templates", () => {
  test("lines take the component's calculation unless the template sets one", () => {
    assert.deepEqual(
      standard.lines.map((l) => [l.code, l.calculation, l.rate, l.amount]),
      [
        ["BASIC", "percent_of_gross", "50", 0],
        ["HRA", "percent_of_basic", "40", 0],
        ["CONVEYANCE", "fixed", "", R(1600)],
        ["SPECIAL", "remainder", "", 0],
      ]
    );
    const own = normaliseTemplate({ name: "Lean", lines: [{ code: "BASIC", rate: "60" }, { code: "SPECIAL" }] }, components);
    assert.equal(own.lines[0].rate, "60");
  });

  test("one remainder, a Basic that is fixed or % of gross, no statutory lines, no duplicates, not over 100%", () => {
    const fields = (body) => {
      try {
        normaliseTemplate(body, components);
      } catch (error) {
        return error.fields;
      }
      return null;
    };
    assert.match(fields({ name: "x", lines: [{ code: "BASIC" }] }).lines, /remainder/);
    assert.match(fields({ name: "x", lines: [{ code: "HRA" }, { code: "SPECIAL" }] }).lines, /Basic/);
    assert.match(fields({ name: "x", lines: [{ code: "BASIC", calculation: "percent_of_basic", rate: "10" }, { code: "SPECIAL" }] }).lines, /Basic must be/);
    assert.ok(fields({ name: "x", lines: [{ code: "BASIC" }, { code: "SPECIAL" }, { code: "PF" }] })["lines.2.calculation"]);
    assert.ok(fields({ name: "x", lines: [{ code: "BASIC" }, { code: "BASIC" }, { code: "SPECIAL" }] })["lines.1.component"]);
    assert.match(fields({ name: "x", lines: [{ code: "BASIC", rate: "90" }, { code: "HRA", rate: "50" }, { code: "SPECIAL" }] }).lines, /more than the gross/);
  });

  test("earnings for a gross: rounded to the rupee, the remainder takes the rest; null when the fixed lines don't fit", () => {
    const rounding = { mode: "half_up", step: 100 };
    assert.deepEqual(
      earningsForGross(standard.lines, R(18307), rounding).map((e) => e.amount),
      [R(9154), R(3662), R(1600), R(3891)]
    );
    assert.equal(earningsForGross(standard.lines, R(2000), rounding), null);
  });
});

describe("CTC split (worked examples)", () => {
  const split = (annual, extra = {}) =>
    computeBreakdown({
      annualCtc: R(annual),
      lines: standard.lines,
      components: byCode,
      rules: { PF: rule("PF"), ESI: rule("ESI"), PT: rule("PT", "Karnataka") },
      employee: { pfApplicable: true, esiApplicable: true },
      month: "2026-05",
      ...extra,
    });

  test("₹6,00,000: monthly ₹50,000 = gross ₹48,200 + employer PF ₹1,800 (on the ceiling); no ESI; est. net ₹46,200", () => {
    const b = split(600000);
    assert.equal(b.monthlyCtc, R(50000));
    assert.equal(b.gross, R(48200));
    assert.deepEqual(b.earnings.map((e) => [e.code, e.amount]), [["BASIC", R(24100)], ["HRA", R(9640)], ["CONVEYANCE", R(1600)], ["SPECIAL", R(12860)]]);
    assert.deepEqual(b.employer, [{ code: "EMPLOYER_PF", name: "Employer PF", amount: R(1800) }]);
    assert.equal(b.ctcRounding, 0);
    assert.deepEqual(b.deductions.map((d) => [d.code, d.amount]), [["PF", R(1800)], ["PT", R(200)]]);
    assert.equal(b.estimatedNet, R(46200));
  });

  test("₹2,40,000: ESI applies; gross ₹18,307 + PF ₹1,098 + ESI ₹595 = ₹20,000 exactly; est. net ₹17,071", () => {
    const b = split(240000);
    assert.equal(b.gross, R(18307));
    assert.deepEqual(b.employer.map((e) => [e.code, e.amount]), [["EMPLOYER_PF", R(1098)], ["EMPLOYER_ESI", R(595)]]);
    assert.equal(b.gross + b.employer.reduce((t, e) => t + e.amount, 0) + b.ctcRounding, b.monthlyCtc);
    assert.deepEqual(b.deductions.map((d) => [d.code, d.amount]), [["PF", R(1098)], ["ESI", R(138)], ["PT", 0]]);
    assert.equal(b.estimatedNet, R(17071));
  });

  test("₹2,54,000 (a monthly CTC with paise): adds up exactly", () => {
    const b = split(254000);
    assert.equal(b.monthlyCtc, 2116667);
    assert.equal(b.gross + b.employer.reduce((t, e) => t + e.amount, 0) + b.ctcRounding, b.monthlyCtc);
  });

  test("no PF or ESI for the employee: gross is the whole monthly CTC", () => {
    const b = split(240000, { employee: { pfApplicable: false, esiApplicable: false } });
    assert.equal(b.gross, R(20000));
    assert.deepEqual(b.employer, []);
  });

  test("a CTC below the fixed lines is refused", () => {
    assert.throws(() => split(12000), (e) => e.statusCode === 400 && Boolean(e.fields.annualCtc));
  });
});

describe("assignments", () => {
  const company = oid();
  const template = { _id: oid(), company, name: "Standard", active: true, lines: standard.lines };
  const actor = { _id: oid() };
  const employee = { _id: oid(), user: { _id: oid() }, company, locationId: null, joiningDate: new Date("2025-01-10"), statutory: { pfApplicable: true, esiApplicable: false }, personal: {} };
  const setup = ({ current = null } = {}) => {
    mock.method(mongoose, "startSession", async () => ({ withTransaction: async (work) => work(), endSession: async () => {} }));
    mock.method(Employee, "findById", () => chain(employee));
    mock.method(Location, "findById", () => chain(null));
    mock.method(SalaryTemplate, "findById", () => chain(template));
    mock.method(SalaryAssignment, "findOne", (filter) => chain(filter.status === "active" ? current : null));
    // Every default component and seeded rule already stored (no seeding).
    mock.method(SalaryComponent, "find", () => chain(components));
    mock.method(PayrollSettings, "findOne", () => chain(null));
    mock.method(StatutoryRule, "find", () => chain(SEED_RULES.map((r) => ({ ...r, _id: oid(), version: 1 }))));
    const writes = { closed: [], created: [], synced: [] };
    mock.method(SalaryAssignment, "updateOne", async (filter, update) => {
      writes.closed.push({ filter, update });
      return { modifiedCount: 1 };
    });
    mock.method(SalaryAssignment, "create", async ([doc]) => {
      writes.created.push(doc);
      return [{ ...doc, _id: oid(), toObject() { return { ...doc, _id: this._id }; } }];
    });
    mock.method(Employee, "updateOne", async (filter, update) => {
      writes.synced.push(update);
      return {};
    });
    return writes;
  };
  const body = (extra = {}) => ({ employeeId: String(employee._id), templateId: String(template._id), annualCtc: "600000", effectiveFrom: "2026-04-01", ...extra });

  test("the first salary is a joining salary, from the joining date on; no amounts in the history", async () => {
    const writes = setup();
    const created = await assignments.assignSalary(body(), actor);
    assert.equal(created.reason, "joining");
    assert.equal(created.annualCtc, R(600000));
    assert.equal(created.gross, R(48200));
    assert.deepEqual(Object.keys(created.history[0]).sort(), ["action", "at", "by", "note"]);
    assert.equal(writes.closed.length, 0);
    await assert.rejects(assignments.assignSalary(body({ effectiveFrom: "2025-01-09" }), actor), (e) => e.statusCode === 400 && Boolean(e.fields.effectiveFrom));
  });

  test("a revision closes the record in force the day before and opens a new one", async () => {
    const current = { _id: oid(), status: "active", effectiveFrom: "2026-04-01" };
    const writes = setup({ current });
    const created = await assignments.assignSalary(body({ annualCtc: "720000", effectiveFrom: "2026-10-01" }), actor);
    assert.equal(created.reason, "revision");
    assert.equal(String(created.revisionOf), String(current._id));
    assert.deepEqual(writes.closed[0].update.$set, { status: "closed", effectiveTo: "2026-09-30" });
    await assert.rejects(assignments.assignSalary(body({ effectiveFrom: "2026-04-01" }), actor), (e) => e.statusCode === 409);
    await assert.rejects(assignments.assignSalary(body({ effectiveFrom: "2026-11-01", reason: "joining" }), actor), (e) => e.statusCode === 400 && Boolean(e.fields.reason));
  });

  test("nobody sets their own salary; never in a locked month", async () => {
    setup();
    await assert.rejects(assignments.assignSalary(body(), { _id: employee.user._id }), (e) => e.statusCode === 403);
    mock.method(payrollLock, "isMonthLocked", async (c, month) => month === "2026-04");
    await assert.rejects(assignments.assignSalary(body(), actor), (e) => e.statusCode === 409 && /locked/.test(e.message));
  });

  test("Employee.annualCtc follows the record in force today, in rupees", async () => {
    mock.method(SalaryAssignment, "findOne", () => chain({ annualCtc: R(600000) }));
    let update = null;
    mock.method(Employee, "updateOne", async (f, u) => {
      update = u;
      return {};
    });
    await assignments.syncAnnualCtc(employee._id);
    assert.deepEqual(update, { $set: { annualCtc: 600000 } });
  });

  test("addDay crosses months and leap days", () => {
    assert.equal(assignments.addDay("2028-03-01", -1), "2028-02-29");
    assert.equal(assignments.addDay("2026-12-31", 1), "2027-01-01");
  });
});

describe("proposals", () => {
  const today = "2026-12-08";
  test("from annualCtc, then salary x 12, then the old structure x 12; from the month's 1st or the joining date", () => {
    assert.deepEqual(planProposal({ employee: { annualCtc: 600000, joiningDate: new Date("2020-01-01") }, today }), {
      annualCtc: R(600000),
      source: "annual_ctc",
      sourceNote: "From the annual CTC on the employee record.",
      effectiveFrom: "2026-12-01",
    });
    const fromSalary = planProposal({ employee: { salary: 25000.5, joiningDate: new Date("2026-12-05") }, today });
    assert.equal(fromSalary.annualCtc, R(300006));
    assert.equal(fromSalary.source, "salary_x12");
    assert.equal(fromSalary.effectiveFrom, "2026-12-05");
    const fromOld = planProposal({ employee: { joiningDate: new Date("2020-01-01") }, oldStructure: { basicSalary: 20000, hra: 8000, allowances: [{ amount: 2000 }] }, today });
    assert.equal(fromOld.annualCtc, R(360000));
    assert.equal(fromOld.source, "old_structure_x12");
    assert.ok(planProposal({ employee: { annualCtc: 0, salary: null }, today }).skip);
  });

  test("the script refuses any database but hrms_dev, writes nothing without --save and never assigns", () => {
    const script = fs.readFileSync(new URL("../src/scripts/proposeSalaryAssignments.js", import.meta.url), "utf8");
    assert.match(script, /if \(dbName !== "hrms_dev"\)/);
    assert.match(script, /const save = args\.includes\("--save"\)/);
    assert.doesNotMatch(script, /SalaryAssignment\.create|assignSalary/);
  });
});

describe("salary stays out of the employee screens", () => {
  const controller = fs.readFileSync(new URL("../src/modules/employees/controllers/employee.js", import.meta.url), "utf8");
  test("employee list and profile never select salary; the form can't set it", () => {
    assert.doesNotMatch(controller, /"\+salary"/);
    assert.match(controller, /Salary and CTC are set with a salary assignment/);
    assert.match(controller, /Only someone with salary\.manage can record the annual CTC/);
  });

  test("old salary structures are read-only; salary routes need salary.read / salary.manage", () => {
    const routes = fs.readFileSync(new URL("../src/routes/index.js", import.meta.url), "utf8");
    assert.match(fs.readFileSync(new URL("../src/modules/payroll/controllers/payroll.js", import.meta.url), "utf8"), /export const createSalaryStructure = readOnly;/);
    assert.match(routes, /r\.get\("\/payroll\/assignments", protect, requirePermission\("salary\.read"\),/);
    assert.match(routes, /r\.post\("\/payroll\/assignments", protect, requirePermission\("salary\.manage"\),/);
    assert.match(routes, /r\.post\("\/payroll\/proposals\/:id\/confirm", protect, requirePermission\("salary\.manage"\),/);
  });
});
