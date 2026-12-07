// Statutory rule sets: worked examples (PF and ESI ceilings, PT slabs,
// LWF months, the TDS estimate), validation, versions and verification.
import { afterEach, describe, mock, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import mongoose from "mongoose";

import {
  SEED_RULES,
  esiFor,
  lwfFor,
  monthEnd,
  normaliseParams,
  normaliseRule,
  pfFor,
  ptFor,
  ruleInForce,
  stateKey,
  tdsEstimate,
  verificationLabel,
} from "../src/modules/payroll/services/statutoryRules.js";
import { percentRounded } from "../src/modules/payroll/services/money.js";
import * as service from "../src/modules/payroll/services/statutoryService.js";
import StatutoryRule from "../src/modules/payroll/models/StatutoryRule.js";

const oid = () => new mongoose.Types.ObjectId();
const R = (rupees) => Math.round(rupees * 100);
const seed = (kind, state = "") => SEED_RULES.find((r) => r.kind === kind && r.stateKey === stateKey(state)).params;
const chain = (value) => {
  const q = {};
  for (const m of ["select", "populate", "lean", "sort"]) q[m] = () => q;
  q.then = (resolve, reject) => Promise.resolve(value).then(resolve, reject);
  return q;
};

afterEach(() => mock.restoreAll());

describe("PF", () => {
  const pf = seed("PF");
  test("₹20,000 PF wage: on the ₹15,000 ceiling, employee ₹1,800, employer ₹1,800 = EPS ₹1,250 + EPF ₹550", () => {
    assert.deepEqual(pfFor(R(20000), pf), { wage: R(20000), base: R(15000), epsWage: R(15000), employee: R(1800), employer: R(1800), eps: R(1250), epf: R(550) });
  });
  test("₹10,000: below the ceiling, employee ₹1,200, EPS ₹833, EPF ₹367", () => {
    const out = pfFor(R(10000), pf);
    assert.equal(out.employee, R(1200));
    assert.equal(out.eps, R(833));
    assert.equal(out.epf, R(367));
  });
  test("contribution on the full wage when the ceiling isn't applied: ₹20,000 -> ₹2,400; EPS still capped at ₹1,250", () => {
    const out = pfFor(R(20000), { ...pf, contributionOnCeiling: false });
    assert.equal(out.employee, R(2400));
    assert.equal(out.eps, R(1250));
    assert.equal(out.epf, R(1150));
  });
  test("prorated wage ₹7,741.94: employee ₹929 (929.03), EPS ₹645 (644.90)", () => {
    const out = pfFor(774194, pf);
    assert.equal(out.employee, R(929));
    assert.equal(out.eps, R(645));
    assert.equal(out.epf, R(929) - R(645));
  });
});

describe("ESI", () => {
  const esi = seed("ESI");
  test("₹21,000 is covered (limit inclusive): employee 0.75% = 157.50 -> ₹158, employer 3.25% = 682.50 -> ₹683 (rounded up)", () => {
    assert.deepEqual(esiFor(R(21000), R(21000), esi), { wage: R(21000), employee: R(158), employer: R(683) });
  });
  test("₹21,000.01 is not covered", () => {
    assert.equal(esiFor(R(21000) + 1, R(21000) + 1, esi), null);
  });
  test("coverage by the full-month wage, contributions on the earned wage: ₹18,000 rate, ₹12,000 earned -> ₹90 and ₹390", () => {
    assert.deepEqual(esiFor(R(18000), R(12000), esi), { wage: R(12000), employee: R(90), employer: R(390) });
  });
  test("rounding up is from the exact value: 0.75% of ₹13,334 = 100.005 -> ₹101", () => {
    assert.equal(esiFor(R(13334), R(13334), esi).employee, R(101));
  });
  test("no double rounding at half_up: 157.495 -> ₹157", () => {
    assert.equal(percentRounded(2099933, "0.75", { mode: "half_up", step: 100 }), R(157));
  });
});

describe("Professional Tax", () => {
  const mh = seed("PT", "Maharashtra");
  test("Maharashtra, men: ₹7,500 -> 0, ₹9,000 -> ₹175, ₹25,000 -> ₹200, February ₹300", () => {
    assert.equal(ptFor(R(7500), "2026-05", "Male", mh), 0);
    assert.equal(ptFor(R(9000), "2026-05", "male", mh), R(175));
    assert.equal(ptFor(R(25000), "2026-05", "male", mh), R(200));
    assert.equal(ptFor(R(25000), "2027-02", "male", mh), R(300));
  });
  test("Maharashtra, women: nil up to ₹25,000, then ₹200", () => {
    assert.equal(ptFor(R(25000), "2026-05", "Female", mh), 0);
    assert.equal(ptFor(R(25000.01), "2026-05", "female", mh), R(200));
  });
  test("gender not recorded: the general slabs", () => {
    assert.equal(ptFor(R(9000), "2026-05", "", mh), R(175));
  });
  test("West Bengal slab edges: ₹10,000 -> 0, ₹10,000.01 -> ₹110, ₹40,000 -> ₹150, ₹40,000.01 -> ₹200", () => {
    const wb = seed("PT", "West Bengal");
    assert.equal(ptFor(R(10000), "2026-05", "", wb), 0);
    assert.equal(ptFor(R(10000.01), "2026-05", "", wb), R(110));
    assert.equal(ptFor(R(40000), "2026-05", "", wb), R(150));
    assert.equal(ptFor(R(40000.01), "2026-05", "", wb), R(200));
  });
});

describe("LWF and the TDS estimate", () => {
  test("LWF only in its months: Maharashtra June ₹25 / ₹75, July nothing", () => {
    assert.deepEqual(lwfFor(R(30000), "2026-06", seed("LWF", "Maharashtra")), { employee: R(25), employer: R(75) });
    assert.deepEqual(lwfFor(R(30000), "2026-07", seed("LWF", "Maharashtra")), { employee: 0, employer: 0 });
  });
  test("TDS estimate: ₹12,75,000 gross -> nil (rebate); ₹18,00,000 -> ₹1,50,800 a year, ₹12,567 a month (rounded up)", () => {
    const tds = seed("TDS");
    assert.equal(tdsEstimate(R(1275000), tds).annualTax, 0);
    // taxable 17,25,000: 20,000 + 40,000 + 60,000 + 25,000 (20% of 1,25,000) = 1,45,000; +4% = 1,50,800
    const out = tdsEstimate(R(1800000), tds);
    assert.equal(out.annualTaxable, R(1725000));
    assert.equal(out.annualTax, R(150800));
    assert.equal(out.monthly, R(12567));
  });
});

describe("validation and versions", () => {
  test("params are checked per field", () => {
    assert.throws(() => normaliseParams("PF", { employeeRate: "12", employerRate: "12", epsRate: "13", wageCeiling: R(15000), epsWageCeiling: R(15000) }), (e) => Boolean(e.fields.epsRate));
    assert.throws(() => normaliseParams("ESI", { employeeRate: "x", employerRate: "3.25", wageLimit: 1.5 }), (e) => Boolean(e.fields.employeeRate && e.fields.wageLimit));
    assert.throws(() => normaliseParams("PT", { slabs: [{ min: 0, max: R(100), amount: 0 }, { min: R(50), max: null, amount: R(200) }] }), (e) => /overlap/.test(e.fields.slabs));
    assert.throws(() => normaliseParams("LWF", { employeeAmount: 1, employerAmount: 1, months: [13] }), (e) => Boolean(e.fields.months));
    assert.throws(() => normaliseParams("TDS", { slabs: [{ upto: null, rate: "0" }, { upto: R(10), rate: "5" }], standardDeduction: 0, rebateLimit: 0, cessRate: "4" }), (e) => Boolean(e.fields.slabs));
    for (const rule of SEED_RULES) assert.doesNotThrow(() => normaliseParams(rule.kind, rule.params), `${rule.kind} ${rule.state}`);
  });

  test("a rule needs a state (PT, LWF), a date and a source", () => {
    assert.throws(() => normaliseRule({ kind: "PT", effectiveFrom: "2026-13-01", source: "", params: seed("PT", "Gujarat") }), (e) => Boolean(e.fields.state && e.fields.effectiveFrom && e.fields.source));
    assert.equal(normaliseRule({ kind: "PF", state: "Goa", effectiveFrom: "2026-04-01", source: "EPFO circular", params: seed("PF") }).state, "");
  });

  test("in force: the latest version on or before the month's last day, per state", () => {
    const rules = [
      { kind: "PT", stateKey: "karnataka", effectiveFrom: "2025-04-01", id: 1 },
      { kind: "PT", stateKey: "karnataka", effectiveFrom: "2026-06-15", id: 2 },
      { kind: "PT", stateKey: "gujarat", effectiveFrom: "2026-01-01", id: 3 },
    ];
    assert.equal(ruleInForce(rules, { kind: "PT", state: "Karnataka", date: monthEnd("2026-05") }).id, 1);
    assert.equal(ruleInForce(rules, { kind: "PT", state: " karnataka ", date: monthEnd("2026-06") }).id, 2);
    assert.equal(ruleInForce(rules, { kind: "PT", state: "Kerala", date: "2026-06-30" }), null);
    assert.equal(monthEnd("2028-02"), "2028-02-29");
  });

  test("every seeded rule starts not verified", async () => {
    mock.method(StatutoryRule, "find", () => chain([]));
    let ops = [];
    mock.method(StatutoryRule, "bulkWrite", async (list) => {
      ops = list;
      return {};
    });
    assert.equal(await service.ensureSeedRules(), SEED_RULES.length);
    assert.ok(ops.every((op) => op.updateOne.update.$setOnInsert.status === "not_verified" && op.updateOne.upsert));
    assert.equal(verificationLabel({ status: "not_verified" }), "Not verified");
    assert.equal(verificationLabel({ status: "verified", verifiedBy: { name: "Asha" }, verifiedAt: "2026-12-01T10:00:00Z" }), "Verified by Asha on 2026-12-01");
  });

  test("an edit makes a new version, not verified; the editor can't verify it; someone else can", async () => {
    const editor = { _id: oid() };
    const other = { _id: oid() };
    const stored = { _id: oid(), kind: "ESI", state: "", stateKey: "", effectiveFrom: "2025-04-01", params: seed("ESI"), source: "x", version: 3, status: "verified", changedBy: null };
    mock.method(StatutoryRule, "findById", () => chain(stored));
    mock.method(StatutoryRule, "exists", async () => null);
    let update = null;
    mock.method(StatutoryRule, "findOneAndUpdate", (filter, u) => {
      update = { filter, u };
      return chain({ ...stored, ...u.$set });
    });
    const out = await service.updateRule(String(stored._id), { params: { ...seed("ESI"), wageLimit: R(25000) } }, editor);
    assert.equal(out.rule.version, 4);
    assert.equal(out.rule.status, "not_verified");
    assert.equal(out.rule.verifiedBy, null);
    assert.equal(update.filter.version, 3);

    Object.assign(stored, out.rule);
    await assert.rejects(service.verifyRule(String(stored._id), {}, editor), (e) => e.statusCode === 403);
    await assert.rejects(service.verifyRule(String(stored._id), { version: 3 }, other), (e) => e.statusCode === 409);
    const verified = await service.verifyRule(String(stored._id), { version: 4 }, other);
    assert.equal(verified.status, "verified");
    assert.equal(String(verified.verifiedBy), String(other._id));
  });

  test("a rule used by an approved run can't be edited", async () => {
    const stored = { _id: oid(), kind: "PF", stateKey: "", effectiveFrom: "2025-04-01", params: seed("PF"), source: "x", version: 1 };
    mock.method(StatutoryRule, "findById", () => chain(stored));
    mock.method(service.ruleUseCheck, "inApprovedRun", async () => true);
    await assert.rejects(service.updateRule(String(stored._id), { source: "y" }, { _id: oid() }), (e) => e.statusCode === 409 && /new version/.test(e.message));
  });

  test("routes: view with the payroll setup, edit with payroll.manage, verify with manage or approve", () => {
    const routes = fs.readFileSync(new URL("../src/routes/index.js", import.meta.url), "utf8");
    assert.match(routes, /r\.get\("\/payroll\/statutory", protect, viewPayrollSetup,/);
    assert.match(routes, /r\.put\("\/payroll\/statutory\/:id", protect, requirePermission\("payroll\.manage"\),/);
    assert.match(routes, /r\.post\("\/payroll\/statutory\/:id\/verify", protect, requireAnyPermission\("payroll\.manage", "payroll\.approve"\),/);
  });
});
