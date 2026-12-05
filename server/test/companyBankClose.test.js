// Closing bank accounts: request rules, closed-account guards, public shape.
// No database access.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";

process.env.COMPANY_DATA_KEY = crypto.randomBytes(32).toString("base64");

const { assertCanRequestClose, assertCanEdit, assertCanVerify, assertCanReview, publicAccount } = await import(
  "../src/modules/organization/services/companyBankService.js"
);
const { default: CompanyBankAccount } = await import("../src/modules/organization/models/CompanyBankAccount.js");

const maker = "64b000000000000000000001";
const checker = "64b000000000000000000002";
const active = { approvedAt: new Date(), approvalStatus: "approved", isPrimary: false, status: "active", requestedBy: maker };
const conflict = (pattern) => (error) => error.statusCode === 409 && pattern.test(error.message);

describe("requesting a close", () => {
  test("an approved, non-primary, active account can be closed", () => {
    assert.doesNotThrow(() => assertCanRequestClose(active));
    assert.doesNotThrow(() => assertCanRequestClose({ ...active, status: undefined }), "older records have no status");
  });

  test("the primary account can't be closed", () => {
    assert.throws(() => assertCanRequestClose({ ...active, isPrimary: true }), conflict(/primary/));
  });

  test("already closed, never approved, or a change pending", () => {
    assert.throws(() => assertCanRequestClose({ ...active, status: "closed" }), conflict(/already closed/));
    assert.throws(() => assertCanRequestClose({ ...active, approvedAt: null }), conflict(/Only approved/));
    assert.throws(() => assertCanRequestClose({ ...active, approvalStatus: "pending_approval" }), conflict(/waiting for approval/));
  });

  test("the close request goes through the same maker-checker review", () => {
    const pending = { ...active, approvalStatus: "pending_approval", pendingChange: { action: "close", closeReason: "Moved bank" } };
    assert.throws(() => assertCanReview(pending, maker), (error) => error.statusCode === 403);
    assert.doesNotThrow(() => assertCanReview(pending, checker));
  });
});

describe("closed accounts", () => {
  const closed = { ...active, status: "closed" };

  test("can't be edited or verified", () => {
    assert.throws(() => assertCanEdit(closed), conflict(/can't be edited/));
    assert.doesNotThrow(() => assertCanEdit(active));
    assert.throws(() => assertCanVerify(closed, checker), conflict(/closed/));
  });

  test("public shape carries status and the close request", () => {
    const account = publicAccount({
      _id: "a",
      accountNumberLast4: "4521",
      status: "closed",
      closeReason: "Moved bank",
      closedAt: new Date("2026-12-05"),
      approvalStatus: "approved",
      approvedAt: new Date(),
    });
    assert.equal(account.status, "closed");
    assert.equal(account.closeReason, "Moved bank");

    const pending = publicAccount({ ...active, _id: "b", pendingChange: { action: "close", closeReason: "Duplicate" } });
    assert.equal(pending.status, "active");
    assert.deepEqual(pending.pendingChange, { action: "close", closeReason: "Duplicate" });
  });

  test("the model never needs a delete: status is a field, defaulting to active", () => {
    const doc = new CompanyBankAccount({
      company: maker,
      holderName: "Acme",
      accountNumberEncrypted: "x",
      accountNumberLast4: "4521",
      accountNumberHash: "h",
      ifsc: "HDFC0001234",
    });
    assert.equal(doc.status, "active");
    assert.deepEqual(CompanyBankAccount.schema.path("status").enumValues, ["active", "closed"]);
  });
});
