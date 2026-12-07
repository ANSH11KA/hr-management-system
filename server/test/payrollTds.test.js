// TDS: entered or imported by HR (all lines or none), the labelled
// estimate, refused after approval, nobody sets their own, payslip
// recalculated when the run is already calculated.
import { afterEach, describe, mock, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import mongoose from "mongoose";

import { ESTIMATE_LABEL, estimateFor, parseCsv, parseTdsImport } from "../src/modules/payroll/services/tdsRules.js";
import * as tds from "../src/modules/payroll/services/tdsService.js";
import { runInputs } from "../src/modules/payroll/services/runService.js";
import { DEFAULT_COMPONENTS } from "../src/modules/payroll/services/componentRules.js";
import { SEED_RULES } from "../src/modules/payroll/services/statutoryRules.js";
import Employee from "../src/modules/employees/models/Employee.js";
import PayrollRun from "../src/modules/payroll/models/PayrollRun.js";
import PayrollTds from "../src/modules/payroll/models/PayrollTds.js";
import PayrollEntry from "../src/modules/payroll/models/PayrollEntry.js";

const oid = () => new mongoose.Types.ObjectId();
const R = (rupees) => Math.round(rupees * 100);
const chain = (value) => {
  const q = {};
  for (const m of ["select", "populate", "lean", "sort", "session", "limit"]) q[m] = () => q;
  q.then = (resolve, reject) => Promise.resolve(value).then(resolve, reject);
  return q;
};
const components = new Map(DEFAULT_COMPONENTS.map((c) => [c.code, c]));
const tdsParams = SEED_RULES.find((r) => r.kind === "TDS").params;

afterEach(() => mock.restoreAll());

describe("CSV import", () => {
  test("parses quotes, commas in quotes, CRLF and a BOM", () => {
    assert.deepEqual(parseCsv('﻿employeeId,amount,note\r\nE1,"1,250.50","Q3, revised"\r\nE2,0,\r\n\r\n'), [
      ["employeeId", "amount", "note"],
      ["E1", "1,250.50", "Q3, revised"],
      ["E2", "0", ""],
    ]);
  });

  test("every line must be right, or nothing is imported (problems listed by line)", () => {
    const known = new Map([["E1", { _id: oid() }], ["E2", { _id: oid() }]]);
    assert.deepEqual(
      parseTdsImport("Employee ID,TDS,Remarks\nE1,2500,Q3\nE2,0,", known).map((l) => [l.employeeId, l.amount, l.note]),
      [
        ["E1", R(2500), "Q3"],
        ["E2", 0, ""],
      ]
    );
    assert.throws(
      () => parseTdsImport("employeeId,amount\nE1,2500\nE9,10\nE1,5\nE2,-3\n,4", known),
      (e) =>
        e.statusCode === 400 &&
        /4 line\(s\) need fixing; nothing was imported/.test(e.message) &&
        /E9 is not an employee/.test(e.fields["line 3"]) &&
        /more than once/.test(e.fields["line 4"]) &&
        /negative/.test(e.fields["line 5"]) &&
        /missing/.test(e.fields["line 6"])
    );
    assert.throws(() => parseTdsImport("name,value\nx,1", known), /employeeId and amount/);
  });
});

describe("the estimate", () => {
  test("labelled as an estimate; ₹6,00,000 structure (₹5,78,400 taxable a year) is nil under the rebate", () => {
    const out = estimateFor({ earnings: [{ code: "BASIC", amount: R(24100) }, { code: "HRA", amount: R(9640) }, { code: "CONVEYANCE", amount: R(1600) }, { code: "SPECIAL", amount: R(12860) }] }, components, tdsParams);
    assert.equal(out.monthly, 0);
    assert.equal(out.label, ESTIMATE_LABEL);
    assert.match(out.label, /^Estimate only/);
  });
  test("₹1,50,000 a month taxable (₹18,00,000 a year): ₹12,567 a month", () => {
    assert.equal(estimateFor({ earnings: [{ code: "BASIC", amount: R(150000) }] }, components, tdsParams).monthly, R(12567));
    assert.equal(estimateFor(null, components, tdsParams), null);
  });
});

describe("setting TDS", () => {
  const company = oid();
  const actor = { _id: oid() };
  const employee = { _id: oid(), company, user: oid(), employeeId: "E1" };
  const body = (extra = {}) => ({ companyId: String(company), month: "2026-11", amount: "2500", ...extra });

  test("refused after approval, for one's own pay, and for another company's employee", async () => {
    mock.method(Employee, "findById", () => chain(employee));
    mock.method(PayrollRun, "findOne", () => chain({ _id: oid(), status: "approved" }));
    await assert.rejects(tds.setTds(String(employee._id), body(), actor), (e) => e.statusCode === 409 && /next run/.test(e.message));
    await assert.rejects(tds.setTds(String(employee._id), body(), { _id: employee.user }), (e) => e.statusCode === 403);
    mock.method(Employee, "findById", () => chain({ ...employee, company: oid() }));
    await assert.rejects(tds.setTds(String(employee._id), body(), actor), (e) => e.statusCode === 404);
  });

  test("saved with who and when but no amount in the history; a calculated run's payslip is recalculated", async () => {
    const run = { _id: oid(), status: "calculated", month: "2026-11", snapshot: { settings: { prorationBasis: "calendar", rounding: { mode: "half_up", step: 100 } }, rules: [], components: [] } };
    mock.method(Employee, "findById", () => chain(employee));
    mock.method(PayrollRun, "findOne", () => chain(run));
    mock.method(PayrollRun, "findById", () => chain(run));
    mock.method(PayrollTds, "findOne", () => chain(null));
    let saved = null;
    mock.method(PayrollTds, "updateOne", async (filter, update, options) => {
      saved = { filter, update, options };
      return {};
    });
    const entry = { _id: oid(), employee: employee._id, employeeSnapshot: { employeeId: "E1", joiningDate: "2020-01-01", state: "Goa" }, assignment: { earnings: [{ code: "BASIC", name: "Basic", amount: R(30000) }], lines: [] }, attendance: { lopDays: 0 }, oneOffs: [] };
    let entryUpdate = null;
    mock.method(PayrollEntry, "findOne", () => chain(entryUpdate ? { ...entry, ...entryUpdate.$set } : entry));
    mock.method(PayrollEntry, "updateOne", async (f, u) => {
      entryUpdate = u;
      return {};
    });
    mock.method(PayrollEntry, "find", () => chain([]));
    let runUpdate = null;
    mock.method(PayrollRun, "updateOne", async (f, u) => {
      runUpdate = u;
      return {};
    });
    const out = await tds.setTds(String(employee._id), body(), actor);
    assert.equal(out.amount, R(2500));
    assert.equal(saved.update.$set.amount, R(2500));
    assert.deepEqual(Object.keys(saved.update.$push.history).sort(), ["action", "at", "by"]);
    assert.equal(saved.update.$push.history.action, "set");
    assert.equal(entryUpdate.$set.tds, R(2500));
    assert.equal(entryUpdate.$set.result.deductions.find((d) => d.code === "TDS").amount, R(2500));
    assert.equal(entryUpdate.$set.result.net, R(27500));
    assert.match(runUpdate.$push.history.note, /TDS changed/);
  });

  test("the run calculation reads the month's TDS", async () => {
    const a = oid();
    mock.method(PayrollTds, "find", () => chain([{ employee: a, amount: R(1000) }]));
    assert.deepEqual([...(await runInputs.tds(oid(), "2026-11"))], [[String(a), R(1000)]]);
  });

  test("an import with one's own line is refused", async () => {
    mock.method(PayrollRun, "findOne", () => chain(null));
    mock.method(Employee, "find", () => chain([{ ...employee, user: { _id: actor._id } }]));
    await assert.rejects(tds.importTds({ companyId: String(company), month: "2026-11", csv: "employeeId,amount\nE1,10" }, actor), (e) => e.statusCode === 403 && /your own TDS \(E1\)/.test(e.message));
  });

  test("routes need payroll.manage", () => {
    const routes = fs.readFileSync(new URL("../src/routes/index.js", import.meta.url), "utf8");
    for (const route of ['r.get("/payroll/tds"', 'r.post("/payroll/tds/import"', 'r.put("/payroll/tds/:employeeId"', 'r.post("/payroll/tds/:employeeId/use-estimate"']) {
      assert.ok(routes.includes(`${route}, protect, requirePermission("payroll.manage")`), route);
    }
  });
});
