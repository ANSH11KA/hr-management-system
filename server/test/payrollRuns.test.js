// Payroll runs: one per company and month, statuses, calculation with a
// snapshot, one-off lines, the approver differing from the preparer, the
// unverified-rule gate, locking.
import { afterEach, beforeEach, describe, mock, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import mongoose from "mongoose";

import { approvalCheck, assertApprover, assertRunMonth, assertTransition, normaliseOneOff, paymentDateFor, totalsOf } from "../src/modules/payroll/services/runRules.js";
import * as runs from "../src/modules/payroll/services/runService.js";
import { payrollLock } from "../src/modules/payroll/services/payrollLock.js";
import { ruleUseCheck } from "../src/modules/payroll/services/statutoryService.js";
import { DEFAULT_COMPONENTS } from "../src/modules/payroll/services/componentRules.js";
import { SEED_RULES } from "../src/modules/payroll/services/statutoryRules.js";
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
import { routeSource } from "./helpers/routeSource.js";

const oid = () => new mongoose.Types.ObjectId();
const R = (rupees) => Math.round(rupees * 100);
const chain = (value) => {
  const q = {};
  for (const m of ["select", "populate", "lean", "sort", "session", "limit"]) q[m] = () => q;
  q.then = (resolve, reject) => Promise.resolve(value).then(resolve, reject);
  return q;
};
const seedRules = SEED_RULES.map((r) => ({ ...r, _id: oid(), version: 1, status: "not_verified" }));
const ruleIds = Object.fromEntries(seedRules.map((r) => [`${r.kind}${r.stateKey}`, r._id]));
const env = { ...process.env };

beforeEach(() => {
  // Nobody to notify (permission lookups find no one).
  mock.method(Permission, "findOne", () => chain(null));
  mock.method(Notification, "insertMany", async (items) => items);
});
afterEach(() => {
  mock.restoreAll();
  for (const key of ["PAYROLL_ALLOW_UNVERIFIED_RULES", "NODE_ENV", "MONGO_URI"]) {
    if (env[key] === undefined) delete process.env[key];
    else process.env[key] = env[key];
  }
});

describe("rules", () => {
  test("transitions: recalculate until approved; never after", () => {
    for (const status of ["draft", "calculated", "under_review"]) assert.doesNotThrow(() => assertTransition({ status }, "calculate"));
    for (const status of ["approved", "locked"]) assert.throws(() => assertTransition({ status }, "calculate"), (e) => e.statusCode === 409 && /can't be recalculated/.test(e.message));
    assert.throws(() => assertTransition({ status: "calculated" }, "approve"), (e) => e.statusCode === 409);
    assert.throws(() => assertTransition({ status: "under_review" }, "lock"), (e) => e.statusCode === 409);
    assert.doesNotThrow(() => assertTransition({ status: "approved" }, "lock"));
  });

  test("the approver must not have created, calculated or changed the run", () => {
    const a = oid();
    const b = oid();
    assert.throws(() => assertApprover({ createdBy: a, preparers: [b] }, { _id: a }), (e) => e.statusCode === 403);
    assert.throws(() => assertApprover({ createdBy: a, preparers: [b] }, { _id: b }), (e) => e.statusCode === 403);
    assert.doesNotThrow(() => assertApprover({ createdBy: a, preparers: [b] }, { _id: oid() }));
  });

  test("approval: blocking issues, rules changed since calculating, unverified rules (refused unless allowed)", () => {
    const rule = { rule: oid(), kind: "PT", state: "Karnataka", version: 2 };
    const run = { status: "under_review", createdBy: oid(), preparers: [], totals: { blocking: 0 }, snapshot: { rules: [rule] } };
    const user = { _id: oid() };
    const current = (version, status) => new Map([[String(rule.rule), { version, status }]]);
    assert.throws(() => approvalCheck({ run: { ...run, totals: { blocking: 2 } }, user, allowUnverified: true, current: current(2, "verified") }), /blocking/);
    assert.throws(() => approvalCheck({ run, user, allowUnverified: true, current: current(3, "verified") }), /changed since the calculation: PT Karnataka \(version 2\)/);
    assert.throws(() => approvalCheck({ run, user, allowUnverified: false, current: current(2, "not_verified") }), (e) => e.statusCode === 409 && /not verified: PT Karnataka \(version 2\)/.test(e.message));
    assert.deepEqual(approvalCheck({ run, user, allowUnverified: true, current: current(2, "not_verified") }), ["PT Karnataka (version 2)"]);
    assert.deepEqual(approvalCheck({ run, user, allowUnverified: false, current: current(2, "verified") }), []);
  });

  test("one-off lines need a reason; only an adjustment may be negative", () => {
    assert.deepEqual(normaliseOneOff({ kind: "bonus", amount: "5000", reason: "Q1" }), { kind: "bonus", amount: R(5000), reason: "Q1" });
    assert.equal(normaliseOneOff({ kind: "adjustment", amount: "-300", reason: "Advance" }).amount, -R(300));
    assert.throws(() => normaliseOneOff({ kind: "bonus", amount: "-1", reason: "x" }), (e) => Boolean(e.fields.amount));
    assert.throws(() => normaliseOneOff({ kind: "reimbursement", amount: "10", reason: " " }), (e) => Boolean(e.fields.reason));
    assert.throws(() => normaliseOneOff({ kind: "gift", amount: "10", reason: "x" }), (e) => Boolean(e.fields.kind));
  });

  test("months: this month or earlier; pay date from the company's pay day; totals", () => {
    assert.throws(() => assertRunMonth("2027-01", "2026-12-08"), /future/);
    assert.doesNotThrow(() => assertRunMonth("2026-12", "2026-12-08"));
    assert.equal(paymentDateFor("2026-12", 7), "2027-01-07");
    assert.deepEqual(totalsOf([{ result: { gross: 10, totalDeductions: 3, net: 7, employerTotal: 2 }, blocking: 1, warnings: 0 }, { result: { gross: 5, totalDeductions: 1, net: 4, employerTotal: 0 }, blocking: 0, warnings: 2 }]), {
      employees: 2,
      gross: 15,
      deductions: 4,
      net: 11,
      employer: 2,
      blocking: 1,
      warnings: 1,
    });
  });
});

describe("one run per company and month", () => {
  test("a second run is refused, also when two start at once", async () => {
    const company = { _id: oid(), name: "Acme" };
    mock.method(Company, "findById", () => chain(company));
    mock.method(PayrollRun, "findOne", () => chain({ status: "calculated" }));
    await assert.rejects(runs.createRun({ companyId: String(company._id), month: "2026-11" }, { _id: oid() }), (e) => e.statusCode === 409 && /already exists/.test(e.message));
    mock.method(PayrollRun, "findOne", () => chain(null));
    mock.method(PayrollRun, "create", async () => {
      throw Object.assign(new Error("dup"), { code: 11000 });
    });
    await assert.rejects(runs.createRun({ companyId: String(company._id), month: "2026-11" }, { _id: oid() }), (e) => e.statusCode === 409);
  });

  test("the model has the unique index", () => {
    const index = PayrollRun.schema.indexes().find(([fields]) => fields.company === 1 && fields.month === 1);
    assert.equal(index[1].unique, true);
  });
});

describe("calculating", () => {
  const company = oid();
  const karnataka = { _id: oid(), name: "Bengaluru", address: { state: "Karnataka" } };
  const emp = (extra) => ({ _id: oid(), employeeId: "E1", user: { _id: oid(), name: "A" }, company, locationId: karnataka._id, joiningDate: new Date("2020-01-01"), statutory: { pfApplicable: true, esicApplicable: false }, personal: { firstName: "Asha", gender: "female" }, bank: {}, employment: {}, ...extra });
  const asha = emp({});
  const nobody = emp({ employeeId: "E2", personal: { firstName: "No salary" } });
  const stateless = emp({ employeeId: "E3", locationId: null, personal: { firstName: "No state" } });
  const salary = { _id: oid(), annualCtc: R(600000), monthlyCtc: R(50000), gross: R(48200), effectiveFrom: "2026-04-01", lines: [], earnings: [["BASIC", 24100], ["HRA", 9640], ["CONVEYANCE", 1600], ["SPECIAL", 12860]].map(([code, a]) => ({ code, name: code, amount: R(a) })) };

  const setup = (status = "draft") => {
    const user = { _id: oid() };
    const run = { _id: oid(), company, month: "2026-11", status, createdBy: user._id, preparers: [user._id], calculatingSince: null };
    const writes = { entries: null, run: null };
    mock.method(PayrollRun, "findOneAndUpdate", (filter, update) => {
      if (update.$set?.calculatingSince instanceof Date) return chain({ ...run, calculatingSince: update.$set.calculatingSince });
      writes.run = update;
      return chain({ ...run, ...update.$set });
    });
    mock.method(PayrollRun, "updateOne", async () => ({}));
    mock.method(PayrollSettings, "findOne", () => chain(null));
    mock.method(Company, "findById", () => chain({ _id: company, name: "Acme", legalName: "Acme Pvt Ltd", address: { addressLine1: "1 MG Road", city: "Bengaluru", state: "Karnataka", postalCode: "560001" } }));
    mock.method(StatutoryRule, "find", () => chain(seedRules));
    mock.method(SalaryComponent, "find", () => chain(DEFAULT_COMPONENTS.map((c) => ({ ...c, _id: oid() }))));
    mock.method(Employee, "find", () => chain([asha, nobody, stateless]));
    mock.method(Location, "find", () => chain([karnataka]));
    mock.method(runs.runInputs, "lop", async () => new Map([[String(asha._id), { lopDays: 2, workingDays: 21, leaveDays: 2, paidLeaveDays: 0, days: [{ date: "2026-11-10", days: 1, reason: "absent" }] }]]));
    mock.method(SalaryAssignment, "findOne", (filter) => chain(String(filter.employee) === String(nobody._id) ? null : salary));
    mock.method(PayrollEntry, "find", () => chain([]));
    mock.method(PayrollEntry, "bulkWrite", async (ops) => {
      writes.entries = ops.map((op) => op.updateOne.update.$set);
      return {};
    });
    mock.method(PayrollEntry, "deleteMany", async () => ({}));
    return { user, run, writes };
  };

  test("each employee with a salary gets an entry with its inputs and result; others are listed as left out", async () => {
    const { user, writes } = setup();
    const out = await runs.calculateRun(String(oid()), user);
    assert.equal(out.status, "calculated");
    assert.equal(writes.entries.length, 2);
    const a = writes.entries.find((e) => e.employeeSnapshot.employeeId === "E1");
    assert.equal(a.employeeSnapshot.state, "Karnataka");
    assert.equal(a.attendance.lopDays, 2);
    assert.equal(a.result.days.paid, 28);
    // November: 30 days; LOP 2/30 of each earning.
    assert.equal(a.result.deductions.find((d) => d.code === "LOP").amount, R(1607 + 643 + 107 + 857));
    assert.ok(a.result.gross - a.result.totalDeductions === a.result.net);
    assert.deepEqual(writes.run.$set.excluded.map((x) => [x.employeeId, x.reason]), [["E2", "No salary assignment in force this month."]]);
    const noState = writes.entries.find((e) => e.employeeSnapshot.employeeId === "E3");
    assert.equal(noState.blocking, 1);
    assert.equal(writes.run.$set.totals.blocking, 1);
    assert.equal(writes.run.$set.paymentDate, "2026-12-01");
    assert.deepEqual(writes.run.$addToSet, { preparers: user._id });
  });

  test("the snapshot keeps the settings, components and every rule version used", async () => {
    const { user, writes } = setup("under_review");
    await runs.calculateRun(String(oid()), user);
    const snap = writes.run.$set.snapshot;
    assert.deepEqual(snap.settings, { prorationBasis: "calendar", rounding: { mode: "half_up", step: 100 }, paymentDay: 1, mode: "statutory", deductAbsences: false });
    assert.deepEqual(snap.company, { name: "Acme", legalName: "Acme Pvt Ltd", address: "1 MG Road, Bengaluru, Karnataka 560001", pan: "" });
    assert.deepEqual(snap.rules.map((r) => `${r.kind}${r.state ? ` ${r.state}` : ""} v${r.version} ${r.status}`).sort(), ["ESI v1 not_verified", "LWF Karnataka v1 not_verified", "PF v1 not_verified", "PT Karnataka v1 not_verified"]);
    assert.equal(String(snap.rules.find((r) => r.kind === "PT").rule), String(ruleIds.PTkarnataka));
    assert.ok(snap.components.some((c) => c.code === "BASIC" && c.pfWage === true));
    // Recalculating under review goes back to calculated.
    assert.equal(writes.run.$set.status, "calculated");
    assert.equal(writes.run.$push.history.action, "recalculated");
  });

  test("a second calculation can't start while one is running", async () => {
    mock.method(PayrollRun, "findOneAndUpdate", () => chain(null));
    mock.method(PayrollRun, "findById", () => chain({ _id: oid(), status: "calculated" }));
    await assert.rejects(runs.calculateRun(String(oid()), { _id: oid() }), (e) => e.statusCode === 409 && /already in progress/.test(e.message));
    mock.method(PayrollRun, "findById", () => chain({ _id: oid(), status: "locked" }));
    await assert.rejects(runs.calculateRun(String(oid()), { _id: oid() }), (e) => e.statusCode === 409 && /locked/.test(e.message));
  });
});

describe("one-off lines", () => {
  const settings = { prorationBasis: "calendar", rounding: { mode: "half_up", step: 100 }, paymentDay: 1 };
  const snapshot = { settings, rules: [{ kind: "PF", params: SEED_RULES[0].params, version: 1 }], components: DEFAULT_COMPONENTS.map((c) => ({ code: c.code, pfWage: c.pfWage, esiWage: c.esiWage })) };
  const entry = {
    _id: oid(),
    employee: oid(),
    oneOffs: [],
    employeeSnapshot: { employeeId: "E1", joiningDate: "2020-01-01", state: "Goa", pfApplicable: true },
    assignment: { earnings: [{ code: "BASIC", name: "Basic", amount: R(30000) }], lines: [] },
    attendance: { lopDays: 0 },
  };

  test("adding one recalculates the payslip and sends a run under review back to calculated", async () => {
    const run = { _id: oid(), status: "under_review", month: "2026-11", snapshot, preparers: [], createdBy: oid() };
    mock.method(PayrollRun, "findById", () => chain(run));
    mock.method(Employee, "exists", async () => null);
    let stored = { ...entry };
    mock.method(PayrollEntry, "findOne", () => chain(stored));
    mock.method(PayrollEntry, "updateOne", async (f, u) => {
      stored = { ...stored, ...u.$set };
      return {};
    });
    mock.method(PayrollEntry, "find", () => chain([stored]));
    let runUpdate = null;
    mock.method(PayrollRun, "updateOne", async (f, u) => {
      runUpdate = u;
      return {};
    });
    const user = { _id: oid() };
    const out = await runs.addOneOff(String(run._id), String(entry._id), { kind: "bonus", amount: "2500", reason: "Festival" }, user);
    assert.equal(out.result.gross, R(32500));
    assert.equal(out.oneOffs[0].reason, "Festival");
    assert.equal(runUpdate.$set.status, "calculated");
    assert.deepEqual(runUpdate.$addToSet, { preparers: user._id });
  });

  test("nobody changes their own pay; not after approval", async () => {
    mock.method(PayrollRun, "findById", () => chain({ _id: oid(), status: "calculated", snapshot }));
    mock.method(PayrollEntry, "findOne", () => chain(entry));
    mock.method(Employee, "exists", async () => ({ _id: entry.employee }));
    await assert.rejects(runs.addOneOff(String(oid()), String(entry._id), { kind: "bonus", amount: "1", reason: "x" }, { _id: oid() }), (e) => e.statusCode === 403);
    mock.method(PayrollRun, "findById", () => chain({ _id: oid(), status: "approved", snapshot }));
    await assert.rejects(runs.addOneOff(String(oid()), String(entry._id), { kind: "bonus", amount: "1", reason: "x" }, { _id: oid() }), (e) => e.statusCode === 409);
  });
});

describe("approval and locking", () => {
  const ruleId = oid();
  const baseRun = () => ({ _id: oid(), status: "under_review", month: "2026-11", createdBy: oid(), preparers: [], totals: { blocking: 0 }, calculatingSince: null, snapshot: { settings: { mode: "statutory", deductAbsences: false }, rules: [{ rule: ruleId, kind: "PF", version: 1, state: "" }] } });

  test("refused while a rule used is not verified; allowed on a dev database with the flag, and recorded", async () => {
    const run = baseRun();
    mock.method(PayrollSettings, "findOne", () => chain(null));
    mock.method(PayrollRun, "findById", () => chain(run));
    mock.method(StatutoryRule, "find", () => chain([{ _id: ruleId, version: 1, status: "not_verified" }]));
    delete process.env.PAYROLL_ALLOW_UNVERIFIED_RULES;
    await assert.rejects(runs.approveRun(String(run._id), { _id: oid() }), (e) => e.statusCode === 409 && /not verified: PF \(version 1\)/.test(e.message));

    Object.assign(process.env, { PAYROLL_ALLOW_UNVERIFIED_RULES: "true", NODE_ENV: "development", MONGO_URI: "mongodb://127.0.0.1:27017/hrms_dev" });
    let update = null;
    mock.method(PayrollRun, "findOneAndUpdate", (f, u) => {
      update = u;
      return chain({ ...run, ...u.$set });
    });
    const out = await runs.approveRun(String(run._id), { _id: oid() });
    assert.deepEqual(out.unverified, ["PF (version 1)"]);
    assert.deepEqual(update.$set["snapshot.unverifiedAtApproval"], ["PF (version 1)"]);
    assert.match(update.$push.history.note, /not verified/);

    process.env.NODE_ENV = "production";
    await assert.rejects(runs.approveRun(String(run._id), { _id: oid() }), (e) => e.statusCode === 409);
  });

  test("the preparer can't approve", async () => {
    const run = baseRun();
    mock.method(PayrollSettings, "findOne", () => chain(null));
    mock.method(PayrollRun, "findById", () => chain(run));
    mock.method(StatutoryRule, "find", () => chain([{ _id: ruleId, version: 1, status: "verified" }]));
    await assert.rejects(runs.approveRun(String(run._id), { _id: run.createdBy }), (e) => e.statusCode === 403);
  });

  test("locking publishes the payslips and runs the after-lock steps; the month is then locked", async () => {
    const run = { ...baseRun(), status: "approved" };
    mock.method(PayrollRun, "findById", () => chain(run));
    mock.method(PayrollRun, "findOneAndUpdate", (f, u) => chain({ ...run, ...u.$set }));
    let published = null;
    mock.method(PayrollEntry, "updateMany", async (f, u) => {
      published = u.$set.published;
      return {};
    });
    const seen = [];
    runs.afterLock.handlers.push(async (locked) => seen.push(locked.status));
    try {
      const out = await runs.lockRun(String(run._id), { _id: oid() });
      assert.equal(out.status, "locked");
      assert.equal(published, true);
      assert.deepEqual(seen, ["locked"]);
    } finally {
      runs.afterLock.handlers.pop();
    }
    mock.method(PayrollRun, "exists", async (filter) => (filter.status === "locked" ? { _id: run._id } : null));
    assert.equal(await payrollLock.isMonthLocked(run.company, "2026-11"), true);
    mock.method(PayrollRun, "exists", async (filter) => (filter.status.$in.includes("approved") ? { _id: run._id } : null));
    assert.equal(await ruleUseCheck.inApprovedRun(ruleId), true);
  });

  test("routes: prepare with payroll.manage, approve with payroll.approve", () => {
    const routes = routeSource();
    assert.match(routes, /r\.post\("\/payroll\/runs", protect, requirePermission\("payroll\.manage"\),/);
    assert.match(routes, /r\.post\("\/payroll\/runs\/:id\/calculate", protect, requirePermission\("payroll\.manage"\),/);
    assert.match(routes, /r\.post\("\/payroll\/runs\/:id\/approve", protect, requirePermission\("payroll\.approve"\),/);
    assert.match(routes, /const viewRuns = requireAnyPermission\("payroll\.manage", "payroll\.approve"\);/);
  });
});

describe("ESI coverage comes from the employee record", () => {
  test("Employee.statutory.esicApplicable (the onboarding field) turns ESI on; nothing else does", async () => {
    const { statutoryFlagsOf } = await import("../src/modules/payroll/services/structureRules.js");
    const { employeeSnapshotOf } = await import("../src/modules/payroll/services/runService.js");
    assert.deepEqual(statutoryFlagsOf({ statutory: { pfApplicable: true, esicApplicable: true } }), { pfApplicable: true, esiApplicable: true });
    assert.deepEqual(statutoryFlagsOf({ statutory: { esiApplicable: true } }), { pfApplicable: false, esiApplicable: false });
    assert.equal(employeeSnapshotOf({ statutory: { esicApplicable: true }, bank: {} }, null).esiApplicable, true);
  });
});
describe("The work state comes from the location's address", () => {
  test("Location.address.state is the work state; a top-level state is ignored", async () => {
    const { locationStateOf } = await import("../src/modules/payroll/services/structureRules.js");
    const { employeeSnapshotOf } = await import("../src/modules/payroll/services/runService.js");
    assert.equal(locationStateOf({ address: { state: " Karnataka " } }), "Karnataka");
    assert.equal(locationStateOf({ state: "Karnataka" }), "");
    assert.equal(locationStateOf(null), "");
    assert.equal(employeeSnapshotOf({ statutory: {}, bank: {} }, { name: "Site", address: { state: "Goa" } }).state, "Goa");
  });
});