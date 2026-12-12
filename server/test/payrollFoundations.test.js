// Payroll foundations: money in paise (exact rates, named rounding),
// company payroll settings, the unverified-rules flag, permissions.
import { afterEach, describe, mock, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import mongoose from "mongoose";

import {
  divRound,
  formatInr,
  maskAmount,
  paiseToRupees,
  parseRate,
  percentOf,
  prorate,
  roundTo,
  sum,
  toPaise,
} from "../src/modules/payroll/services/money.js";
import {
  basisDays,
  effectiveSettings,
  normalisePayrollSettings,
  settingsChanges,
} from "../src/modules/payroll/services/payrollSettingsRules.js";
import { allowUnverifiedRules } from "../src/modules/payroll/services/payrollEnv.js";
import * as settingsService from "../src/modules/payroll/services/payrollSettingsService.js";
import Company from "../src/modules/organization/models/Company.js";
import PayrollSettings from "../src/modules/payroll/models/PayrollSettings.js";
import { DEFAULT_ROLE_PERMISSIONS, NOT_GRANTED_BY_DEFAULT, PERMISSION_CODES } from "../src/modules/users/permissionDefaults.js";
import { routeSource } from "./helpers/routeSource.js";

const oid = () => new mongoose.Types.ObjectId();
const chain = (value) => {
  const q = {};
  for (const m of ["select", "populate", "lean"]) q[m] = () => q;
  q.then = (resolve, reject) => Promise.resolve(value).then(resolve, reject);
  return q;
};

afterEach(() => mock.restoreAll());

describe("money in paise", () => {
  test("rupees in, paise out, exactly; at most 2 decimals; no negatives unless allowed", () => {
    assert.equal(toPaise("21000"), 2100000);
    assert.equal(toPaise("1,234.5"), 123450);
    assert.equal(toPaise("₹0.07"), 7);
    assert.equal(toPaise(0.1 + 0.2), 30); // 0.30000000000000004 is still 30 paise
    assert.equal(toPaise("-50", { allowNegative: true }), -5000);
    assert.throws(() => toPaise("12.345"), /at most 2 decimals/);
    assert.throws(() => toPaise("-1"), /can't be negative/);
    assert.throws(() => toPaise(""), /required/);
    assert.equal(paiseToRupees(123405), "1234.05");
    assert.equal(paiseToRupees(-5), "-0.05");
    assert.equal(formatInr(12345678), "₹1,23,456.78");
    assert.equal(formatInr(99), "₹0.99");
    assert.equal(maskAmount(123), "₹•••");
  });

  test("rates are exact fractions", () => {
    assert.deepEqual(parseRate("0.75"), { num: 75, den: 100 });
    assert.deepEqual(parseRate("12"), { num: 12, den: 1 });
    assert.throws(() => parseRate("-1"), /number/);
    assert.throws(() => parseRate("1.1234567"), /6 decimals/);
  });

  test("worked examples: PF 12% of ₹15,000 = ₹1,800; ESI 0.75% of ₹20,999 = ₹157.49 -> ₹158 rounded up", () => {
    assert.equal(percentOf(1500000, "12"), 180000);
    const esi = percentOf(2099900, "0.75");
    assert.equal(esi, 15749); // 15749.25 paise -> 15749
    assert.equal(roundTo(esi, { mode: "up", step: 100 }), 15800);
    assert.equal(roundTo(esi, { mode: "half_up", step: 100 }), 15700);
    assert.equal(roundTo(esi, { mode: "down", step: 100 }), 15700);
    assert.equal(roundTo(15750, { mode: "half_up", step: 100 }), 15800);
    assert.equal(roundTo(15749, { mode: "none", step: 1 }), 15749);
  });

  test("division rounding, including negatives (recoveries)", () => {
    assert.equal(divRound(5, 2, "half_up"), 3);
    assert.equal(divRound(-5, 2, "half_up"), -3);
    assert.equal(divRound(5, 2, "down"), 2);
    assert.equal(divRound(-5, 2, "down"), -2);
    assert.equal(divRound(5, 2, "up"), 3);
    assert.equal(divRound(-5, 2, "up"), -2);
    assert.throws(() => divRound(1.5, 2), /whole number/);
  });

  test("proration: ₹30,000 for 20 of 30 days = ₹20,000; 25.5 of 31 days; half days stay exact", () => {
    assert.equal(prorate(3000000, 20, 30), 2000000);
    assert.equal(prorate(3000000, 25.5, 31), 2467742); // 3000000 × 51 / 62 = 2467741.93…
    assert.equal(prorate(3000000, 0, 26), 0);
    assert.throws(() => prorate(3000000, 2.25, 30), /half days/);
    assert.equal(sum([2000000, -15000, 7]), 1985007);
  });
});

describe("payroll settings", () => {
  test("proration basis: calendar days of the month, or a fixed 26 / 30", () => {
    assert.equal(basisDays("calendar", "2026-02"), 28);
    assert.equal(basisDays("calendar", "2028-02"), 29);
    assert.equal(basisDays("calendar", "2026-12"), 31);
    assert.equal(basisDays("26", "2026-02"), 26);
    assert.equal(basisDays("30", "2026-02"), 30);
  });

  test("validation per field; defaults when nothing is stored", () => {
    const bad = normalisePayrollSettings({ prorationBasis: "25", rounding: { mode: "none", step: 100 }, paymentDay: 31 });
    assert.deepEqual(Object.keys(bad.errors).sort(), ["paymentDay", "prorationBasis", "rounding"]);
    const ok = normalisePayrollSettings({ prorationBasis: "26", rounding: { mode: "up", step: "100" }, paymentDay: 7 });
    assert.deepEqual(ok, { errors: {}, values: { prorationBasis: "26", rounding: { mode: "up", step: 100 }, paymentDay: 7 } });
    assert.deepEqual(effectiveSettings(null), { prorationBasis: "calendar", rounding: { mode: "half_up", step: 100 }, paymentDay: 1, mode: "statutory", deductAbsences: false });
    assert.deepEqual(settingsChanges(effectiveSettings(null), { ...effectiveSettings(null), paymentDay: 7 }), [{ field: "paymentDay", from: 1, to: 7 }]);
  });

  test("saving records who changed what; nothing changed is not recorded; bad input names the field", async () => {
    const company = { _id: oid(), name: "Acme" };
    mock.method(Company, "findById", () => chain(company));
    mock.method(PayrollSettings, "findOne", () => chain(null));
    const writes = [];
    mock.method(PayrollSettings, "updateOne", async (filter, update, options) => {
      writes.push({ filter, update, options });
      return {};
    });
    const user = { _id: oid() };
    const out = await settingsService.savePayrollSettings(String(company._id), { paymentDay: 7 }, user);
    assert.equal(out.changed, true);
    assert.equal(writes[0].options.upsert, true);
    assert.deepEqual(writes[0].update.$push.history.changes, [{ field: "paymentDay", from: 1, to: 7 }]);
    assert.equal(String(writes[0].update.$push.history.by), String(user._id));
    const same = await settingsService.savePayrollSettings(String(company._id), { paymentDay: 1 }, user);
    assert.equal(same.changed, false);
    assert.equal(writes.length, 1);
    await assert.rejects(settingsService.savePayrollSettings(String(company._id), { paymentDay: 40 }, user), (e) => e.statusCode === 400 && Boolean(e.fields?.paymentDay));
  });
});

describe("unverified statutory rules may be approved only on a dev database, by choice", () => {
  const dev = { PAYROLL_ALLOW_UNVERIFIED_RULES: "true", NODE_ENV: "development", MONGO_URI: "mongodb+srv://u:p@cluster.example.net/hrms_dev" };
  test("on only with the flag, never in production or on the hrms database", () => {
    assert.equal(allowUnverifiedRules(dev), true);
    assert.equal(allowUnverifiedRules({ ...dev, PAYROLL_ALLOW_UNVERIFIED_RULES: "1" }), false);
    assert.equal(allowUnverifiedRules({ ...dev, PAYROLL_ALLOW_UNVERIFIED_RULES: undefined }), false);
    assert.equal(allowUnverifiedRules({ ...dev, NODE_ENV: "production" }), false);
    assert.equal(allowUnverifiedRules({ ...dev, MONGO_URI: "mongodb+srv://u:p@cluster.example.net/hrms?retryWrites=true" }), false);
  });
});

describe("permissions", () => {
  test("payroll and salary permissions are held by nobody by default, HR included", () => {
    for (const code of ["payroll.manage", "payroll.approve", "salary.read", "salary.manage"]) {
      assert.ok(PERMISSION_CODES.includes(code), code);
      assert.ok(NOT_GRANTED_BY_DEFAULT.includes(code), code);
      for (const role of ["hr", "manager", "employee"]) assert.ok(!DEFAULT_ROLE_PERMISSIONS[role].includes(code), `${role} ${code}`);
    }
    assert.ok(!PERMISSION_CODES.includes("payroll.org.read"));
  });

  test("everyone sees their own payslips", () => {
    for (const role of ["hr", "manager", "employee"]) assert.ok(DEFAULT_ROLE_PERMISSIONS[role].includes("payslip.own.read"), role);
  });

  test("routes: salary data behind salary.*, settings behind payroll.manage, no role names", () => {
    const routes = routeSource().replace(/\r\n/g, "\n");
    const block = routes.slice(routes.indexOf("// PAYROLL MANAGEMENT"), routes.indexOf("// NOTIFICATIONS"));
    assert.doesNotMatch(block, /\badmin,|authorize\(|employeeOnly/);
    assert.match(block, /r\.get\("\/payroll", protect, requirePermission\("salary\.read"\)/);
    assert.match(block, /r\.put\("\/payroll\/salary-structures\/:id", protect, requirePermission\("salary\.manage"\)/);
    assert.match(block, /r\.put\("\/payroll\/settings\/:companyId", protect, requirePermission\("payroll\.manage"\)/);
    assert.match(block, /r\.get\("\/payroll\/me", protect, requirePermission\("payroll\.own\.read"\), requireEmployeeProfile/);
  });
});
