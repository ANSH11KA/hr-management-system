// Create employee (9-section form): invite links, identity / statutory /
// attendance validation, and draft sanitising. No database access.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

import {
  assertInviteUsable,
  createInvite,
  hashInviteToken,
  isInviteToken,
  newPasswordError,
} from "../src/modules/users/services/inviteService.js";
import {
  usesBiometric,
  validateAttendanceSetup,
  validateIdentity,
  validateMicr,
  validateStatutory,
} from "../src/modules/employees/utils/onboardingRules.js";
import { sanitizeDraftData } from "../src/modules/employees/services/employeeDraftService.js";

const status = (code) => (error) => error.statusCode === code;

describe("invite links", () => {
  test("a random 43-character token; only its SHA-256 hash is stored", () => {
    const now = new Date("2026-12-06T10:00:00Z");
    const invite = createInvite(now);
    assert.ok(isInviteToken(invite.token));
    assert.equal(invite.tokenHash, hashInviteToken(invite.token));
    assert.notEqual(invite.tokenHash, invite.token);
    assert.equal(invite.expiresAt.toISOString(), "2026-12-09T10:00:00.000Z", "72 hours");
    assert.notEqual(createInvite(now).token, invite.token);
  });

  test("usable only while pending, active and not expired", () => {
    const now = new Date("2026-12-06T10:00:00Z");
    const pending = { mustSetPassword: true, isActive: true, inviteExpiresAt: new Date("2026-12-07T00:00:00Z") };
    assert.doesNotThrow(() => assertInviteUsable(pending, now));
    assert.throws(() => assertInviteUsable(null, now), status(404));
    assert.throws(() => assertInviteUsable({ ...pending, mustSetPassword: false }, now), status(404), "already used");
    assert.throws(() => assertInviteUsable({ ...pending, isActive: false }, now), status(403));
    assert.throws(() => assertInviteUsable({ ...pending, inviteExpiresAt: new Date("2026-12-06T09:59:59Z") }, now), status(410));
  });

  test("rejects malformed tokens before any lookup", () => {
    assert.equal(isInviteToken("short"), false);
    assert.equal(isInviteToken("a".repeat(43)), true);
    assert.equal(isInviteToken("$".repeat(43)), false);
    assert.equal(isInviteToken(undefined), false);
  });

  test("new password rules", () => {
    assert.equal(newPasswordError("Monsoon2026"), "");
    assert.match(newPasswordError("short1"), /8 characters/);
    assert.match(newPasswordError("onlyletters"), /number/);
    assert.match(newPasswordError("asha.rao2026", { email: "asha.rao@demo.com" }), /email/);
    assert.match(newPasswordError("Ravindra2026", { name: "Ravindra Kumar" }), /name/);
    assert.match(newPasswordError(undefined), /Enter/);
  });
});

describe("identity on create", () => {
  test("Aadhaar: last 4 digits kept; a full number only if its check digit is right (test/aadhaar.test.js)", () => {
    assert.deepEqual(validateIdentity({ aadhaarLast4: "1234" }).errors, {});
    assert.ok(validateIdentity({ aadhaarLast4: "12345" }).errors["personal.aadhaarLast4"]);
    assert.ok(validateIdentity({ aadhaarNumber: "234567890123" }).errors["personal.aadhaarLast4"], "wrong check digit");
    assert.equal(validateIdentity({ aadhaarLast4: "1234" }).values.aadhaarNumber, "", "never stored");
  });

  test("PAN must be an individual's (4th letter P)", () => {
    assert.deepEqual(validateIdentity({ panNumber: "abcpr1234k" }).errors, {});
    assert.equal(validateIdentity({ panNumber: "abcpr1234k" }).values.panNumber, "ABCPR1234K");
    assert.match(validateIdentity({ panNumber: "AAACR1234K" }).errors["personal.panNumber"], /individual/);
    assert.ok(validateIdentity({ panNumber: "ABC" }).errors["personal.panNumber"]);
  });

  test("MICR: 9 digits when given", () => {
    assert.deepEqual(validateMicr({ micr: "560240005" }).errors, {});
    assert.deepEqual(validateMicr({}).errors, {});
    assert.ok(validateMicr({ micr: "5602" }).errors["bank.micr"]);
  });
});

describe("statutory", () => {
  test("UAN, PF and ESIC formats", () => {
    const ok = validateStatutory({ pfApplicable: "true", uan: "1001 2345 6789", pfNumber: "MH/BAN/0012345/000/0001234", esicApplicable: true, esicNumber: "1234567890" });
    assert.deepEqual(ok.errors, {});
    assert.equal(ok.values.uan, "100123456789");
    assert.equal(ok.values.pfApplicable, true);
    const bad = validateStatutory({ uan: "123", esicNumber: "12345", pfNumber: "12" });
    assert.deepEqual(Object.keys(bad.errors).sort(), ["statutory.esicNumber", "statutory.pfNumber", "statutory.uan"]);
  });
});

describe("attendance mode and biometric consent", () => {
  const today = "2026-12-06";

  test("web attendance needs no consent, and none is stored", () => {
    const result = validateAttendanceSetup({ mode: "web", biometricConsent: { given: true, date: "2026-12-01", method: "digital" } }, { today });
    assert.deepEqual(result.errors, {});
    assert.equal(result.values.biometricConsent.given, false);
    assert.equal(result.values.deviceUserId, "");
  });

  test("biometric modes need consent given, dated and how", () => {
    for (const mode of ["biometric", "web_and_biometric"]) {
      assert.ok(usesBiometric(mode));
      const missing = validateAttendanceSetup({ mode }, { today });
      assert.deepEqual(
        Object.keys(missing.errors).sort(),
        ["attendance.biometricConsent.date", "attendance.biometricConsent.given", "attendance.biometricConsent.method"]
      );
    }
    const ok = validateAttendanceSetup(
      { mode: "biometric", deviceUserId: "E-1042", biometricConsent: { given: "true", date: "2026-12-05", method: "signed_form" } },
      { today, userId: "u1" }
    );
    assert.deepEqual(ok.errors, {});
    assert.deepEqual(ok.values.biometricConsent, { given: true, date: "2026-12-05", method: "signed_form", recordedBy: "u1", withdrawnAt: null });
    assert.equal(ok.values.deviceUserId, "E-1042");
  });

  test("consent can't be dated in the future; unknown modes are refused", () => {
    const future = validateAttendanceSetup({ mode: "biometric", biometricConsent: { given: true, date: "2026-12-07", method: "digital" } }, { today });
    assert.match(future.errors["attendance.biometricConsent.date"], /future/);
    assert.ok(validateAttendanceSetup({ mode: "face" }, { today }).errors["attendance.mode"]);
    assert.equal(validateAttendanceSetup({}, { today }).values.mode, "web", "default");
  });
});

describe("draft data", () => {
  test("drops passwords, full Aadhaar and the account-number confirmation", () => {
    const clean = sanitizeDraftData({
      password: "x",
      personal: { firstName: "Asha", aadhaarNumber: "234567890123", aadhaarLast4: "0123", notes: "Aadhaar 2345 6789 0123 seen" },
      bank: { accountNumber: "5010 0123 4567 89", confirmAccountNumber: "50100123456789" },
    });
    assert.deepEqual(clean, {
      personal: { firstName: "Asha", aadhaarLast4: "0123", notes: "Aadhaar  seen" },
      bank: { accountNumber: "50100123456789" },
    });
  });

  test("a 12-digit account number is kept (the draft is encrypted)", () => {
    assert.equal(sanitizeDraftData({ bank: { accountNumber: "123456789012" } }).bank.accountNumber, "123456789012");
  });

  test("a 12-digit UAN is kept too; other 12-digit runs are still blanked", () => {
    const clean = sanitizeDraftData({ statutory: { uan: "100123456789" }, personal: { notes: "100123456789" } });
    assert.equal(clean.statutory.uan, "100123456789");
    assert.equal(clean.personal.notes, "");
  });

  test("refuses non-objects, Mongo operators and oversized drafts", () => {
    assert.throws(() => sanitizeDraftData(null), status(400));
    assert.throws(() => sanitizeDraftData([1]), status(400));
    assert.deepEqual(sanitizeDraftData({ $where: "1", a: { $gt: 1, b: 2 } }), { a: { b: 2 } });
    assert.throws(() => sanitizeDraftData({ a: Array.from({ length: 50 }, () => "x".repeat(5000)) }), status(413));
  });
});

describe("routes", () => {
  const routes = fs.readFileSync(new URL("../src/routes/index.js", import.meta.url), "utf8").replace(/\r\n/g, "\n");

  test("drafts and invite regeneration need employee.create", () => {
    for (const path of ['"/employee-drafts"', '"/employee-drafts/:id"', '"/employees/:id/invite"']) {
      const lines = routes.split("\n").filter((line) => line.includes(path));
      assert.ok(lines.length, path);
      for (const line of lines) assert.match(line, /protect, createsEmployees,/, line);
    }
    assert.match(routes, /const createsEmployees = requirePermission\("employee\.create"\);/);
  });

  test("the public invite endpoints are rate limited", () => {
    const app = fs.readFileSync(new URL("../src/app.js", import.meta.url), "utf8");
    // Limits come from config/rateLimits.js (pinned in rateLimits.test.js).
    assert.match(app, /app\.use\(\s*"\/api\/auth\/invite",\s*limiter\(limits\.invite/);
  });

  test("create no longer takes a password from HR", () => {
    const controller = fs.readFileSync(new URL("../src/modules/employees/controllers/employee.js", import.meta.url), "utf8");
    assert.match(controller, /Passwords aren't set by HR/);
    assert.doesNotMatch(controller, /bcrypt\.hash\(\s*password/);
  });
});

describe("models", () => {
  test("Employee accepts the new fields and validates them", async () => {
    const { default: Employee } = await import("../src/modules/employees/models/Employee.js");
    const base = { employeeId: "E1", user: "64b0000000000000000000e1", department: "Engineering", joiningDate: new Date("2026-01-01") };
    const ok = new Employee({
      ...base,
      personal: { firstName: "Asha", lastName: "Rao", aadhaarLast4: "0123", fatherName: "Mohan Rao" },
      bank: { micr: "560240005" },
      statutory: { pfApplicable: true, uan: "100123456789" },
      attendance: { mode: "biometric", biometricConsent: { given: true, date: "2026-12-05", method: "signed_form" } },
    });
    assert.equal(ok.validateSync(), undefined);
    const bad = new Employee({ ...base, personal: { aadhaarLast4: "12345" }, bank: { micr: "12" }, attendance: { mode: "face" } });
    const errors = Object.keys(bad.validateSync()?.errors || {}).sort();
    assert.deepEqual(errors, ["attendance.mode", "bank.micr", "personal.aadhaarLast4"]);
  });

  test("User invite fields; the token hash is never selected by default", async () => {
    const { default: User } = await import("../src/modules/users/models/User.js");
    assert.equal(User.schema.path("inviteTokenHash").options.select, false);
    assert.equal(User.schema.path("mustSetPassword").options.default, false);
  });
});

describe("IFSC lookup for employee bank details", () => {
  const ok = (body) => ({ ok: true, status: 200, json: async () => body });

  test("passes the branch MICR through (to cross-check the cheque)", async () => {
    const { createIfscLookup } = await import("../src/modules/organization/services/ifscLookup.js");
    const lookup = createIfscLookup({ baseUrl: "https://example.test", fetchImpl: async () => ok({ BANK: "HDFC Bank", BRANCH: "Indiranagar", MICR: "560240005" }) });
    assert.equal((await lookup("HDFC0001234")).micr, "560240005");
    const noMicr = createIfscLookup({ baseUrl: "https://example.test", fetchImpl: async () => ok({ BANK: "X", MICR: "NA" }) });
    assert.equal((await noMicr("HDFC0005678")).micr, "");
  });

  test("route: company managers or anyone who creates employees", () => {
    const routes = fs.readFileSync(new URL("../src/routes/index.js", import.meta.url), "utf8").replace(/\r\n/g, "\n");
    assert.match(routes, /"\/organization\/ifsc\/:ifsc",\s*protect,\s*requireAnyPermission\("organization\.company\.manage", "employee\.create"\)/);
  });
});

describe("joining document types", () => {
  test("every type the employee forms offer is accepted", async () => {
    const { default: Employee } = await import("../src/modules/employees/models/Employee.js");
    const allowed = Employee.schema.path("documents").schema.path("documentType").enumValues;
    for (const type of ["Resume", "PAN Card", "Aadhaar Card (Masked)", "Address Proof", "Passport", "Voter ID", "Cancelled Cheque", "Offer Letter", "Other"]) {
      assert.ok(allowed.includes(type), type);
    }
    assert.ok(!allowed.includes("Aadhaar Card"), "only the masked Aadhaar is stored");
  });
});
