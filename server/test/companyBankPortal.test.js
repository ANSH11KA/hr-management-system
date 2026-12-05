// Pure tests for step 4 (04 bank accounts, 05 portals). No database:
// importing the services loads Mongoose models but never connects.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";

process.env.COMPANY_DATA_KEY = crypto.randomBytes(32).toString("base64");

const { encryptSecret, decryptSecret, hashSecret, maskTail } = await import("../src/shared/utils/secretField.js");
const { assertCanReview, publicAccount } = await import("../src/modules/organization/services/companyBankService.js");
const { findSecretKeys } = await import("../src/modules/organization/services/companyPortalService.js");
const { createIfscLookup } = await import("../src/modules/organization/services/ifscLookup.js");
const { diffEntries, auditValue } = await import("../src/modules/organization/services/companyAuditService.js");
const { default: CompanyPortal } = await import("../src/modules/organization/models/CompanyPortal.js");

describe("secretField", () => {
  test("round-trips and never stores plain text", () => {
    const stored = encryptSecret("50100123454521");
    assert.ok(!stored.includes("50100123454521"));
    assert.equal(decryptSecret(stored), "50100123454521");
    assert.notEqual(encryptSecret("50100123454521"), stored, "random IV per value");
  });

  test("tampered values decrypt to empty", () => {
    const [iv, tag, data] = encryptSecret("123456").split(":");
    assert.equal(decryptSecret(`${iv}:${tag}:${data.replace(/.$/, (c) => (c === "0" ? "1" : "0"))}`), "");
  });

  test("hash is stable and masking shows last four", () => {
    assert.equal(hashSecret("123456789"), hashSecret("123456789"));
    assert.notEqual(hashSecret("123456789"), hashSecret("123456780"));
    assert.equal(maskTail("50100123454521"), "•••• 4521");
    assert.equal(maskTail(""), "");
  });
});

describe("bank maker-checker", () => {
  const maker = "64b000000000000000000001";
  const checker = "64b000000000000000000002";
  const pending = { approvalStatus: "pending_approval", pendingChange: { holderName: "X" }, requestedBy: maker };

  test("the maker cannot approve their own change", () => {
    assert.throws(() => assertCanReview(pending, maker), (error) => error.statusCode === 403);
    assert.throws(() => assertCanReview({ ...pending, requestedBy: { _id: maker } }, maker), (error) => error.statusCode === 403);
  });

  test("a different user can review", () => {
    assert.doesNotThrow(() => assertCanReview(pending, checker));
  });

  test("nothing to review without a pending change", () => {
    assert.throws(() => assertCanReview({ ...pending, approvalStatus: "approved" }, checker), (error) => error.statusCode === 409);
    assert.throws(() => assertCanReview({ ...pending, pendingChange: null }, checker), (error) => error.statusCode === 409);
  });

  test("public shape never includes the full or encrypted number", () => {
    const encrypted = encryptSecret("50100123454521");
    const account = publicAccount({
      _id: "a",
      holderName: "Acme",
      accountNumberEncrypted: encrypted,
      accountNumberHash: hashSecret("50100123454521"),
      accountNumberLast4: "4521",
      ifsc: "HDFC0001234",
      approvalStatus: "pending_approval",
      pendingChange: { accountNumberEncrypted: encrypted, accountNumberHash: "h", accountNumberLast4: "4521", ifsc: "HDFC0001234" },
    });
    const json = JSON.stringify(account);
    assert.ok(!json.includes("50100123454521"));
    assert.ok(!json.includes(encrypted));
    assert.ok(!json.includes("accountNumberHash"));
    assert.equal(account.accountNumberMasked, "•••• 4521");
    assert.equal(account.pendingChange.accountNumberMasked, "•••• 4521");
  });
});

describe("portals", () => {
  test("secret-looking keys are detected", () => {
    assert.deepEqual(findSecretKeys({ loginId: "a", password: "x", otp: "1", mpin: "2", portal: "gst" }), ["password", "otp", "mpin"]);
    assert.deepEqual(findSecretKeys({ loginId: "a", registeredEmail: "b", portal: "gst" }), []);
  });

  test("the model has no password field and refuses unknown fields", () => {
    assert.equal(CompanyPortal.schema.path("password"), undefined);
    assert.throws(
      () => new CompanyPortal({ company: "64b000000000000000000001", portal: "gst", password: "x" }),
      /not in schema/
    );
  });
});

describe("IFSC lookup", () => {
  const ok = (body) => ({ ok: true, status: 200, json: async () => body });

  test("validates format before calling out", async () => {
    let calls = 0;
    const lookup = createIfscLookup({ fetchImpl: async () => (calls++, ok({})) });
    await assert.rejects(lookup("HDFC1234567"), (error) => error.statusCode === 400);
    assert.equal(calls, 0);
  });

  test("returns bank and branch, then serves from cache", async () => {
    let calls = 0;
    const lookup = createIfscLookup({
      baseUrl: "https://example.test",
      fetchImpl: async () => (calls++, ok({ BANK: "HDFC Bank", BRANCH: "Andheri East", CITY: "Mumbai", STATE: "MAHARASHTRA" })),
    });
    const first = await lookup("hdfc0001234");
    assert.equal(first.bank, "HDFC Bank");
    assert.equal(first.branch, "Andheri East");
    assert.equal(first.cached, false);
    assert.equal((await lookup("HDFC0001234")).cached, true);
    assert.equal(calls, 1);
  });

  test("cache entries expire", async () => {
    let time = 0;
    let calls = 0;
    const lookup = createIfscLookup({
      baseUrl: "https://example.test",
      ttlMs: 1000,
      now: () => time,
      fetchImpl: async () => (calls++, ok({ BANK: "B", BRANCH: "C" })),
    });
    await lookup("HDFC0001234");
    time = 2000;
    await lookup("HDFC0001234");
    assert.equal(calls, 2);
  });

  test("offline or failing provider -> 503, unknown IFSC -> 404", async () => {
    const offline = createIfscLookup({ baseUrl: "https://example.test", fetchImpl: async () => { throw new TypeError("fetch failed"); } });
    await assert.rejects(offline("HDFC0001234"), (error) => error.statusCode === 503);

    const failing = createIfscLookup({ baseUrl: "https://example.test", fetchImpl: async () => ({ ok: false, status: 500 }) });
    await assert.rejects(failing("HDFC0001234"), (error) => error.statusCode === 503);

    const missing = createIfscLookup({ baseUrl: "https://example.test", fetchImpl: async () => ({ ok: false, status: 404 }) });
    await assert.rejects(missing("HDFC0001234"), (error) => error.statusCode === 404);

    const off = createIfscLookup({ baseUrl: "off", fetchImpl: async () => ok({}) });
    await assert.rejects(off("HDFC0001234"), (error) => error.statusCode === 503);
  });
});

describe("audit diff", () => {
  test("only changed fields produce entries", () => {
    const entries = diffEntries({
      entity: "company",
      before: { pan: "AAACA1234A", lin: "", udyam: "" },
      after: { pan: "AAACA1234A", lin: "L1", udyam: "" },
      fields: ["pan", "lin", "udyam"],
    });
    assert.deepEqual(entries.map((e) => [e.field, e.oldValue, e.newValue]), [["lin", "", "L1"]]);
  });

  test("values are stringified and capped", () => {
    assert.equal(auditValue(["a", "b"]), "a, b");
    assert.equal(auditValue(null), "");
    assert.equal(auditValue("x".repeat(500)).length, 300);
  });
});
