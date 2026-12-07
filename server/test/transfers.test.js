// Employee transfers: the rules (transferRules.js) and the service's state
// changes with the model calls stubbed. No database access.
import { afterEach, describe, mock, test } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import {
  TRANSFER_TYPES,
  applyBlocker,
  assignmentsMatch,
  buildAssignmentSnapshot,
  buildOrganizationInput,
  generateTransferNumber,
  getIndiaDateKey,
  parseTransferEffectiveDate,
  validateReviewDecision,
  validateTransferRequest,
} from "../src/modules/organization/services/transferRules.js";
import {
  applyApprovedTransfer,
  cancelTransferRequest,
  createTransferDraft,
  reviewTransferRequest,
  submitTransferForApproval,
} from "../src/modules/organization/services/employeeTransferService.js";
import EmployeeTransfer from "../src/modules/organization/models/EmployeeTransfer.js";
import Employee from "../src/modules/employees/models/Employee.js";

const id = (n) => `64b00000000000000000${String(n).padStart(4, "0")}`;
const status = (code) => (error) => error.statusCode === code;
const TODAY = "2026-12-07";

// A query stub: chainable, and awaitable as `value`.
const query = (value) => {
  const q = {
    select: () => q,
    lean: () => q,
    session: () => q,
    populate: () => q,
    then: (resolve, reject) => Promise.resolve(value).then(resolve, reject),
  };
  return q;
};

afterEach(() => mock.restoreAll());

describe("transfer rules", () => {
  test("effective date: a picker date stays that day; real dates only", () => {
    const parsed = parseTransferEffectiveDate("2026-12-31");
    assert.equal(parsed.dateKey, "2026-12-31");
    assert.equal(parsed.date.toISOString(), "2026-12-31T00:00:00.000Z");
    assert.throws(() => parseTransferEffectiveDate("2026-02-30"), status(400));
    assert.throws(() => parseTransferEffectiveDate(""), status(400));
    assert.throws(() => parseTransferEffectiveDate("not a date"), status(400));
    // An ISO time late on the 6th UTC is the 7th in India.
    assert.equal(parseTransferEffectiveDate("2026-12-06T20:00:00Z").dateKey, "2026-12-07");
  });

  test("IST date keys and transfer numbers", () => {
    assert.equal(getIndiaDateKey(new Date("2026-12-06T18:29:00Z")), "2026-12-06");
    assert.equal(getIndiaDateKey(new Date("2026-12-06T18:31:00Z")), "2026-12-07");
    const number = generateTransferNumber(new Date("2026-12-07T05:00:00Z"));
    assert.match(number, /^TRF-20261207-[0-9A-F]{8}$/);
    assert.notEqual(generateTransferNumber(), generateTransferNumber());
  });

  test("request: reason, type, and a reason for a backdated date", () => {
    const valid = { effectiveDate: TODAY, reason: "  Team restructure ", today: TODAY };
    const values = validateTransferRequest(valid);
    assert.equal(values.reason, "Team restructure");
    assert.equal(values.transferType, "Multiple Changes");
    assert.equal(values.isBackdated, false);

    assert.throws(() => validateTransferRequest({ ...valid, reason: "abc" }), /at least 5 characters/);
    assert.throws(() => validateTransferRequest({ ...valid, transferType: "Promotion?" }), /Invalid transfer type/);
    assert.throws(() => validateTransferRequest({ ...valid, effectiveDate: "2026-12-01" }), /backdated transfer requires/);
    const backdated = validateTransferRequest({ ...valid, effectiveDate: "2026-12-01", backdatedReason: " Late paperwork " });
    assert.equal(backdated.isBackdated, true);
    assert.equal(backdated.backdatedReason, "Late paperwork");
    assert.throws(() => validateTransferRequest({ ...valid, backdatedReason: "x".repeat(2001) }), /2000/);
    for (const type of TRANSFER_TYPES) assert.equal(validateTransferRequest({ ...valid, transferType: type }).transferType, type);
  });

  test("review decision: approve, or reject with a reason", () => {
    assert.equal(validateReviewDecision("Approved"), "");
    assert.equal(validateReviewDecision("Rejected", "  Budget freeze "), "Budget freeze");
    assert.throws(() => validateReviewDecision("Rejected", "no"), status(400));
    assert.throws(() => validateReviewDecision("Maybe"), status(400));
  });

  test("snapshot and comparison: project managers in any order; ids or documents", () => {
    const employee = {
      company: id(1),
      departmentId: id(2),
      manager: { _id: id(3) },
      projectManagers: [id(4), id(5)],
    };
    const snapshot = buildAssignmentSnapshot(employee);
    assert.equal(snapshot.businessUnit, null);
    assert.equal(snapshot.reportingManager._id, id(3));
    assert.equal(assignmentsMatch(snapshot, { ...snapshot, reportingManager: id(3), projectManagers: [id(5), id(4)] }), true);
    assert.equal(assignmentsMatch(snapshot, { ...snapshot, projectManagers: [id(4)] }), false);
    assert.equal(assignmentsMatch(snapshot, { ...snapshot, department: id(9) }), false);
    assert.equal(assignmentsMatch(snapshot, { ...snapshot, siteManager: id(9) }), false);
  });

  test("organization input uses the employee field names", () => {
    assert.deepEqual(buildOrganizationInput({ company: id(1), department: id(2), reportingManager: id(3) }), {
      company: id(1),
      businessUnitId: undefined,
      departmentId: id(2),
      subDepartmentId: undefined,
      designationId: undefined,
      jobLevelId: undefined,
      locationId: undefined,
      manager: id(3),
      functionalManager: undefined,
      projectManagers: [],
      siteManager: undefined,
    });
  });

  test("apply: approved, due, employee still active, assignment unchanged", () => {
    const ready = { status: "Approved", effectiveDateKey: TODAY, today: TODAY, employeeStatus: "probation", assignmentUnchanged: true };
    assert.equal(applyBlocker(ready), null);
    assert.equal(applyBlocker({ ...ready, status: "Pending" }).statusCode, 409);
    assert.equal(applyBlocker({ ...ready, effectiveDateKey: "2026-12-08" }).statusCode, 400);
    assert.equal(applyBlocker({ ...ready, employeeStatus: "exited" }).statusCode, 400);
    assert.equal(applyBlocker({ ...ready, assignmentUnchanged: false }).statusCode, 409);
  });
});

describe("transfer service (models stubbed)", () => {
  const HR = id(100);
  const OTHER_HR = id(101);
  const TRANSFER = id(200);
  const EMPLOYEE = id(300);

  test("create: refuses bad ids, a missing or exited employee, and a second open transfer", async () => {
    await assert.rejects(createTransferDraft({ employeeId: "x", requestedBy: HR }), /Invalid employee ID/);
    await assert.rejects(createTransferDraft({ employeeId: EMPLOYEE, requestedBy: "x" }), /Invalid requester ID/);

    mock.method(Employee, "findById", () => query(null));
    await assert.rejects(createTransferDraft({ employeeId: EMPLOYEE, requestedBy: HR }), status(404));

    mock.restoreAll();
    mock.method(Employee, "findById", () => query({ employmentStatus: "exited" }));
    await assert.rejects(createTransferDraft({ employeeId: EMPLOYEE, requestedBy: HR }), /Only active or probation/);

    mock.restoreAll();
    mock.method(Employee, "findById", () => query({ employmentStatus: "active" }));
    mock.method(EmployeeTransfer, "findOne", () => query({ status: "Pending" }));
    await assert.rejects(createTransferDraft({ employeeId: EMPLOYEE, requestedBy: HR }), (error) => error.statusCode === 409 && /\(Pending\)/.test(error.message));
  });

  test("submit: only the creator's draft", async () => {
    mock.method(EmployeeTransfer, "findById", async () => ({ status: "Pending", requestedBy: HR }));
    await assert.rejects(submitTransferForApproval({ transferId: TRANSFER, submittedBy: HR }), /Only draft/);

    mock.restoreAll();
    mock.method(EmployeeTransfer, "findById", async () => ({ status: "Draft", requestedBy: HR }));
    await assert.rejects(submitTransferForApproval({ transferId: TRANSFER, submittedBy: OTHER_HR }), status(403));

    const update = mock.method(EmployeeTransfer, "findOneAndUpdate", async () => ({ status: "Pending" }));
    const result = await submitTransferForApproval({ transferId: TRANSFER, submittedBy: HR });
    assert.equal(result.status, "Pending");
    const [filter, change] = update.mock.calls[0].arguments;
    assert.deepEqual(filter, { _id: TRANSFER, status: "Draft", requestedBy: HR });
    assert.equal(change.$push.auditHistory.action, "Submitted");
  });

  test("submit: a race lost to another request is a 409", async () => {
    mock.method(EmployeeTransfer, "findById", async () => ({ status: "Draft", requestedBy: HR }));
    mock.method(EmployeeTransfer, "findOneAndUpdate", async () => null);
    await assert.rejects(submitTransferForApproval({ transferId: TRANSFER, submittedBy: HR }), status(409));
  });

  test("review: pending only, never one's own; a rejection keeps its reason", async () => {
    const update = mock.method(EmployeeTransfer, "findOneAndUpdate", async () => ({ status: "Rejected" }));
    await reviewTransferRequest({ transferId: TRANSFER, reviewedBy: OTHER_HR, decision: "Rejected", rejectionReason: " Not budgeted " });
    const [filter, change] = update.mock.calls[0].arguments;
    assert.deepEqual(filter, { _id: TRANSFER, status: "Pending", requestedBy: { $ne: OTHER_HR } });
    assert.equal(change.$set.rejectionReason, "Not budgeted");
    assert.equal(change.$push.auditHistory.remarks, "Not budgeted");

    mock.restoreAll();
    mock.method(EmployeeTransfer, "findOneAndUpdate", async () => null);
    mock.method(EmployeeTransfer, "findById", () => query({ status: "Pending", requestedBy: HR }));
    await assert.rejects(reviewTransferRequest({ transferId: TRANSFER, reviewedBy: HR, decision: "Approved" }), status(403));
    await assert.rejects(reviewTransferRequest({ transferId: TRANSFER, reviewedBy: OTHER_HR, decision: "Approved" }), status(409));

    mock.restoreAll();
    mock.method(EmployeeTransfer, "findOneAndUpdate", async () => null);
    mock.method(EmployeeTransfer, "findById", () => query(null));
    await assert.rejects(reviewTransferRequest({ transferId: TRANSFER, reviewedBy: OTHER_HR, decision: "Approved" }), status(404));

    await assert.rejects(reviewTransferRequest({ transferId: TRANSFER, reviewedBy: OTHER_HR, decision: "Rejected" }), status(400));
  });

  test("cancel: only the requester, while Draft or Pending", async () => {
    const update = mock.method(EmployeeTransfer, "findOneAndUpdate", async () => ({ status: "Cancelled" }));
    assert.equal((await cancelTransferRequest({ transferId: TRANSFER, cancelledBy: HR })).status, "Cancelled");
    assert.deepEqual(update.mock.calls[0].arguments[0].status, { $in: ["Draft", "Pending"] });

    mock.restoreAll();
    mock.method(EmployeeTransfer, "findOneAndUpdate", async () => null);
    mock.method(EmployeeTransfer, "findById", () => query({ status: "Pending", requestedBy: HR }));
    await assert.rejects(cancelTransferRequest({ transferId: TRANSFER, cancelledBy: OTHER_HR }), status(403));
    await assert.rejects(cancelTransferRequest({ transferId: TRANSFER, cancelledBy: HR }), status(409));
  });

  describe("apply", () => {
    const fakeSession = () => {
      mock.method(mongoose, "startSession", async () => ({
        withTransaction: async (work) => work(),
        endSession: async () => {},
      }));
    };
    const employee = { _id: EMPLOYEE, employmentStatus: "active", departmentId: id(2), company: id(1) };
    const transfer = (overrides = {}) => ({
      status: "Approved",
      employee: EMPLOYEE,
      effectiveDate: new Date("2020-01-01T00:00:00Z"),
      from: buildAssignmentSnapshot(employee),
      ...overrides,
    });

    test("refuses a transfer not approved, not yet due, for an exited employee, or out of date", async () => {
      fakeSession();
      const cases = [
        [transfer({ status: "Pending" }), employee, 409, /Only approved/],
        [transfer({ effectiveDate: new Date("2999-01-01T00:00:00Z") }), employee, 400, /before its effective date/],
        [transfer(), { ...employee, employmentStatus: "exited" }, 400, /active or probation/],
        [transfer(), { ...employee, departmentId: id(9) }, 409, /has changed since/],
        [null, employee, 404, /not found/],
      ];
      for (const [record, person, code, message] of cases) {
        mock.method(EmployeeTransfer, "findById", () => query(record));
        mock.method(Employee, "findById", () => query(person));
        await assert.rejects(applyApprovedTransfer({ transferId: TRANSFER, appliedBy: HR }), (error) => error.statusCode === code && message.test(error.message));
        EmployeeTransfer.findById.mock.restore();
        Employee.findById.mock.restore();
      }
    });

    test("refuses bad ids before opening a session", async () => {
      const start = mock.method(mongoose, "startSession");
      await assert.rejects(applyApprovedTransfer({ transferId: "x", appliedBy: HR }), status(400));
      await assert.rejects(applyApprovedTransfer({ transferId: TRANSFER, appliedBy: "x" }), status(400));
      assert.equal(start.mock.callCount(), 0);
    });
  });
});
