// Salary components: the seed, validation, built-in protection, history.
import { afterEach, describe, mock, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import mongoose from "mongoose";

import { DEFAULT_COMPONENTS, componentChanges, normaliseComponent, sortComponents } from "../src/modules/payroll/services/componentRules.js";
import * as service from "../src/modules/payroll/services/componentService.js";
import SalaryComponent from "../src/modules/payroll/models/SalaryComponent.js";
import Company from "../src/modules/organization/models/Company.js";

const oid = () => new mongoose.Types.ObjectId();
const chain = (value) => {
  const q = {};
  for (const m of ["select", "populate", "lean", "sort"]) q[m] = () => q;
  q.then = (resolve, reject) => Promise.resolve(value).then(resolve, reject);
  return q;
};
const fieldsOf = (fn) => {
  try {
    fn();
  } catch (error) {
    return error.fields || {};
  }
  return null;
};

afterEach(() => mock.restoreAll());

describe("the seed", () => {
  test("has the planned components with the right types", () => {
    const byCode = Object.fromEntries(DEFAULT_COMPONENTS.map((c) => [c.code, c]));
    for (const code of ["BASIC", "HRA", "CONVEYANCE", "SPECIAL", "OTHER_ALLOWANCES", "BONUS"]) assert.equal(byCode[code].type, "earning", code);
    for (const code of ["PF", "ESI", "PT", "TDS", "LOP", "OTHER_DEDUCTIONS", "LWF"]) assert.equal(byCode[code].type, "deduction", code);
    for (const code of ["EMPLOYER_PF", "EMPLOYER_ESI", "EMPLOYER_LWF"]) assert.equal(byCode[code].type, "employer_contribution", code);
    assert.equal(byCode.BASIC.calculation, "percent_of_gross");
    assert.equal(byCode.BASIC.pfWage, true);
    assert.equal(byCode.HRA.calculation, "percent_of_basic");
    assert.equal(byCode.SPECIAL.calculation, "remainder");
    assert.equal(byCode.CONVEYANCE.amount, 160000);
    assert.equal(byCode.BONUS.esiWage, false);
    assert.equal(byCode.TDS.calculation, "per_run");
    assert.equal(byCode.LOP.calculation, "lop");
    assert.equal(DEFAULT_COMPONENTS.filter((c) => c.calculation === "remainder").length, 1);
    assert.equal(new Set(DEFAULT_COMPONENTS.map((c) => c.code)).size, DEFAULT_COMPONENTS.length);
  });

  test("seeding adds only the missing codes and never changes existing ones", async () => {
    const company = oid();
    mock.method(SalaryComponent, "find", () => chain([{ code: "BASIC" }, { code: "PF" }]));
    let ops = null;
    mock.method(SalaryComponent, "bulkWrite", async (list) => {
      ops = list;
      return {};
    });
    const added = await service.ensureDefaultComponents(company);
    assert.equal(added, DEFAULT_COMPONENTS.length - 2);
    assert.ok(ops.every((op) => op.updateOne.upsert && op.updateOne.update.$setOnInsert && !op.updateOne.update.$set));
    assert.ok(!ops.some((op) => ["BASIC", "PF"].includes(op.updateOne.filter.code)));
  });
});

describe("validation", () => {
  test("a new earning: code, name, calculation and its value", () => {
    assert.deepEqual(normaliseComponent({ code: "lta", name: "LTA", type: "earning", calculation: "percent_of_basic", rate: "8.33" }), {
      name: "LTA",
      code: "LTA",
      type: "earning",
      calculation: "percent_of_basic",
      rate: "8.33",
      amount: 0,
      taxable: true,
      pfWage: false,
      esiWage: false,
      active: true,
    });
    assert.equal(normaliseComponent({ code: "FOOD", name: "Food", type: "earning", calculation: "fixed", amount: "1,250.50" }).amount, 125050);
    const bad = fieldsOf(() => normaliseComponent({ code: "1x", name: "", type: "employer_contribution", calculation: "statutory" }));
    assert.deepEqual(Object.keys(bad).sort(), ["calculation", "code", "name", "type"]);
    assert.ok(fieldsOf(() => normaliseComponent({ code: "X1", name: "X", type: "earning", calculation: "percent_of_gross", rate: "120" })).rate);
    assert.ok(fieldsOf(() => normaliseComponent({ code: "X1", name: "X", type: "earning", calculation: "fixed", amount: "-5" })).amount);
  });

  test("deductions are fixed or per run, and never count for wages", () => {
    assert.ok(fieldsOf(() => normaliseComponent({ code: "LOAN", name: "Loan", type: "deduction", calculation: "remainder" })).calculation);
    assert.ok(fieldsOf(() => normaliseComponent({ code: "LOAN", name: "Loan", type: "deduction", calculation: "per_run", pfWage: true })).pfWage);
    assert.equal(normaliseComponent({ code: "LOAN", name: "Loan", type: "deduction", calculation: "per_run" }).taxable, false);
  });

  test("built-in components keep their calculation; statutory ones can't be switched off; code and type never change", () => {
    const pf = { ...DEFAULT_COMPONENTS.find((c) => c.code === "PF") };
    assert.deepEqual(normaliseComponent({ name: "EPF" }, pf), { name: "EPF" });
    assert.ok(fieldsOf(() => normaliseComponent({ calculation: "fixed", amount: 100 }, pf)).calculation);
    assert.ok(fieldsOf(() => normaliseComponent({ active: false }, pf)).active);
    assert.ok(fieldsOf(() => normaliseComponent({ code: "EPF" }, pf)).code);
    const bonus = { ...DEFAULT_COMPONENTS.find((c) => c.code === "BONUS") };
    assert.deepEqual(normaliseComponent({ active: false }, bonus), { active: false });
    const basic = { ...DEFAULT_COMPONENTS.find((c) => c.code === "BASIC") };
    assert.ok(fieldsOf(() => normaliseComponent({ type: "deduction" }, basic)).type);
    assert.deepEqual(normaliseComponent({ rate: "40" }, basic), { calculation: "percent_of_gross", rate: "40", amount: 0 });
  });

  test("history records what changed; sorting is earnings, deductions, employer", () => {
    assert.deepEqual(componentChanges({ name: "Basic", rate: "50" }, { name: "Basic", rate: "40" }), [{ field: "rate", from: "50", to: "40" }]);
    const sorted = sortComponents([...DEFAULT_COMPONENTS].reverse()).map((c) => c.type);
    assert.deepEqual([...new Set(sorted)], ["earning", "deduction", "employer_contribution"]);
  });
});

describe("service", () => {
  test("a duplicate code is refused with 409; an update records who changed what", async () => {
    const company = { _id: oid(), name: "Acme" };
    mock.method(Company, "findById", () => chain(company));
    mock.method(SalaryComponent, "find", () => chain(DEFAULT_COMPONENTS.map((c) => ({ code: c.code }))));
    mock.method(SalaryComponent, "exists", async () => ({ _id: oid() }));
    await assert.rejects(service.createComponent(String(company._id), { code: "BASIC", name: "Basic 2", type: "earning", calculation: "fixed", amount: 1 }, { _id: oid() }), (e) => e.statusCode === 409);

    const existing = { _id: oid(), ...DEFAULT_COMPONENTS.find((c) => c.code === "HRA") };
    mock.method(SalaryComponent, "findById", () => chain(existing));
    let update = null;
    mock.method(SalaryComponent, "findByIdAndUpdate", (id, u) => {
      update = u;
      return chain({ ...existing, ...u.$set });
    });
    const user = { _id: oid() };
    const out = await service.updateComponent(String(existing._id), { rate: "50" }, user);
    assert.equal(out.changed, true);
    assert.deepEqual(update.$push.history.changes, [{ field: "rate", from: "40", to: "50" }]);
    assert.equal(String(update.$push.history.by), String(user._id));
  });

  test("routes: viewing needs salary.read, salary.manage or payroll.manage; changing needs salary.manage", () => {
    const routes = fs.readFileSync(new URL("../src/routes/index.js", import.meta.url), "utf8");
    assert.match(routes, /const viewPayrollSetup = requireAnyPermission\("salary\.read", "salary\.manage", "payroll\.manage", "payroll\.approve"\);/);
    assert.match(routes, /r\.get\("\/payroll\/components\/:companyId", protect, viewPayrollSetup,/);
    assert.match(routes, /r\.post\("\/payroll\/components\/:companyId", protect, requirePermission\("salary\.manage"\),/);
    assert.match(routes, /r\.put\("\/payroll\/component\/:id", protect, requirePermission\("salary\.manage"\),/);
  });
});
