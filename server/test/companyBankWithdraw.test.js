// Pending bank requests are never replaced; only the requester can withdraw.
// No database access.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";

process.env.COMPANY_DATA_KEY = crypto.randomBytes(32).toString("base64");

const {
  assertNoPendingChange,
  assertCanRequestClose,
  assertCanWithdraw,
  assertCanReview,
  PENDING_CHANGE_MESSAGE,
  WITHDRAW_OTHERS_MESSAGE,
} = await import("../src/modules/organization/services/companyBankService.js");
const { APPROVAL_STATUSES, AUDIT_ACTIONS } = await import("../src/modules/organization/utils/companyProfileConstants.js");
const { default: CompanyBankAccount } = await import("../src/modules/organization/models/CompanyBankAccount.js");

const maker = "64b000000000000000000001";
const other = "64b000000000000000000002";

const approved = { approvedAt: new Date(), approvalStatus: "approved", status: "active", isPrimary: false, requestedBy: other };
const pendingEdit = { ...approved, approvalStatus: "pending_approval", requestedBy: maker, pendingChange: { action: "update", holderName: "X" } };
const pendingClose = { ...pendingEdit, pendingChange: { action: "close", closeReason: "Moved" } };
const pendingNew = { approvedAt: null, approvalStatus: "pending_approval", requestedBy: maker, pendingChange: { holderName: "X" } };

const blocked = (error) => error.statusCode === 409 && error.message === PENDING_CHANGE_MESSAGE;

describe("a pending change is never replaced", () => {
  test("edits are blocked while any request is pending", () => {
    for (const account of [pendingEdit, pendingClose, pendingNew]) {
      assert.throws(() => assertNoPendingChange(account), blocked);
    }
  });

  test("close requests are blocked with the same message", () => {
    assert.throws(() => assertCanRequestClose(pendingEdit), blocked);
    assert.throws(() => assertCanRequestClose(pendingClose), blocked);
  });

  test("approved, rejected and withdrawn accounts can take a new request", () => {
    assert.doesNotThrow(() => assertNoPendingChange(approved));
    assert.doesNotThrow(() => assertNoPendingChange({ ...pendingNew, approvalStatus: "rejected" }));
    assert.doesNotThrow(() => assertNoPendingChange({ ...pendingNew, approvalStatus: "withdrawn" }));
  });
});

describe("withdrawing", () => {
  test("only the requester can withdraw", () => {
    assert.doesNotThrow(() => assertCanWithdraw(pendingEdit, maker));
    assert.doesNotThrow(() => assertCanWithdraw(pendingClose, maker));
    assert.doesNotThrow(() => assertCanWithdraw(pendingNew, { _id: maker }));
    assert.throws(
      () => assertCanWithdraw(pendingEdit, other),
      (error) => error.statusCode === 403 && error.message === WITHDRAW_OTHERS_MESSAGE
    );
  });

  test("nothing to withdraw without a pending request", () => {
    assert.throws(() => assertCanWithdraw(approved, other), (error) => error.statusCode === 409);
  });

  test("a withdrawn new account can't be approved", () => {
    assert.throws(() => assertCanReview({ ...pendingNew, approvalStatus: "withdrawn" }, other), (error) => error.statusCode === 409);
  });

  test("model and audit accept the new values", () => {
    assert.ok(APPROVAL_STATUSES.includes("withdrawn"));
    assert.ok(AUDIT_ACTIONS.includes("withdraw"));
    assert.ok(CompanyBankAccount.schema.path("pendingChange.previousRequestedBy"));
  });
});
