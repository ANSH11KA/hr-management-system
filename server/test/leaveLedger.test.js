// Leave ledger and notifications: append-only ledger and audit, which leave
// types a new request may use, credit entries, and who is notified about
// each leave event. No database access (Mongoose rejects in middleware,
// before anything is sent).
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import LeaveTransaction from "../src/modules/leave/models/LeaveTransaction.js";
import LeaveAudit from "../src/modules/leave/models/LeaveAudit.js";
import LeaveRequest from "../src/modules/leave/models/LeaveRequest.js";
import { creditEntry } from "../src/modules/leave/services/leaveBalanceService.js";
import { buildLeaveNotifications } from "../src/modules/leave/services/leaveNotifications.js";
import { resolveLeaveTypeForRequest } from "../src/modules/leave/services/leaveService.js";
import { mergeWithDefaults } from "../src/modules/leave/services/leaveTypeRules.js";
import { inboxFilter } from "../src/modules/notifications/controllers/notification.js";

const id = () => new mongoose.Types.ObjectId();
const appendOnly = /append-only/;

describe("the ledger and the audit trail are append-only", () => {
  for (const [label, Model] of [
    ["LeaveTransaction", LeaveTransaction],
    ["LeaveAudit", LeaveAudit],
  ]) {
    test(`${label}: updates, replaces and deletes are rejected`, async () => {
      await assert.rejects(Model.updateOne({}, { $set: { days: 5 } }), appendOnly);
      await assert.rejects(Model.updateMany({}, { $set: { days: 5 } }), appendOnly);
      await assert.rejects(Model.findOneAndUpdate({}, { $set: { days: 5 } }), appendOnly);
      await assert.rejects(Model.replaceOne({}, {}), appendOnly);
      await assert.rejects(Model.deleteOne({}), appendOnly);
      await assert.rejects(Model.deleteMany({}), appendOnly);
      await assert.rejects(Model.findOneAndDelete({}), appendOnly);
    });

    test(`${label}: saving an existing entry is rejected`, async () => {
      const existing = Model.hydrate({ _id: id() });
      // Skip validation to reach the save hook.
      await assert.rejects(existing.save({ validateBeforeSave: false }), appendOnly);
    });
  }

  test("balances may be negative (older EL entries); days may not", () => {
    const entry = new LeaveTransaction({
      employee: id(),
      type: "PAID_LEAVE",
      direction: "DEBIT",
      days: 1,
      balanceChange: -1,
      balanceBefore: 0,
      balanceAfter: -1,
      idempotencyKey: "k",
    });
    assert.equal(entry.validateSync(), undefined);
    entry.days = -1;
    assert.ok(entry.validateSync().errors.days);
  });

  test("COMP_OFF_CREDIT is a ledger type", () => {
    const entry = new LeaveTransaction({ employee: id(), leaveType: "CL", type: "COMP_OFF_CREDIT", direction: "CREDIT", days: 0.5, balanceChange: 0.5, balanceBefore: 0, balanceAfter: 0.5, idempotencyKey: "c" });
    assert.equal(entry.validateSync(), undefined);
  });
});

describe("leave requests use leave type codes", () => {
  const types = mergeWithDefaults([{ code: "ML", name: "Maternity", paid: true, isActive: false }]);

  test("active codes only, any case", () => {
    assert.equal(resolveLeaveTypeForRequest("el", types).code, "EL");
    assert.equal(resolveLeaveTypeForRequest("CL", types).leaveType.name, "Comp-off");
    for (const value of ["Casual", "Earned", "ML", "", undefined, "XX"]) {
      assert.throws(() => resolveLeaveTypeForRequest(value, types), (error) => error.statusCode === 400, String(value));
    }
  });

  test("the model accepts codes and the older names, nothing else", () => {
    const base = { employee: id(), startDate: new Date(), endDate: new Date(), reason: "x" };
    assert.equal(new LeaveRequest({ ...base, leaveType: "EL" }).validateSync(), undefined);
    assert.equal(new LeaveRequest({ ...base, leaveType: "Casual" }).validateSync(), undefined);
    assert.ok(new LeaveRequest({ ...base, leaveType: "casual leave" }).validateSync().errors.leaveType);
  });
});

describe("credit entries", () => {
  test("running balance and direction", () => {
    const employee = id();
    assert.deepEqual(creditEntry({ employee, code: "EL", days: 1, balance: 2.5, type: "MONTHLY_CREDIT" }), {
      employee,
      leaveType: "EL",
      direction: "CREDIT",
      days: 1,
      balanceChange: 1,
      balanceBefore: 2.5,
      balanceAfter: 3.5,
      type: "MONTHLY_CREDIT",
    });
    const debit = creditEntry({ employee, code: "CL", days: -0.5, balance: 1, type: "ADJUSTMENT" });
    assert.equal(debit.direction, "DEBIT");
    assert.equal(debit.days, 0.5);
    assert.equal(debit.balanceAfter, 0.5);
  });
});

describe("leave notifications go to the applicant and the approver", () => {
  const applicantUser = id();
  const managerUser = id();
  const hrUser = id();
  const applicant = { userId: applicantUser, name: "Asha Rao", employeeId: id() };
  const leave = (fields = {}) => ({
    _id: id(),
    startDate: new Date("2026-12-14T00:00:00+05:30"),
    endDate: new Date("2026-12-15T23:59:59.999+05:30"),
    requestedDays: 2,
    paidDays: 1,
    unpaidDays: 1,
    ...fields,
  });
  const build = (fields) => buildLeaveNotifications({ typeName: "Earned leave", applicant, ...fields });

  test("submitted: to the manager, or to HR when there is none", () => {
    const [toManager] = build({ event: "submitted", leave: leave(), approverUserId: managerUser, actorUserId: applicantUser });
    assert.equal(toManager.type, "LEAVE_SUBMITTED");
    assert.equal(String(toManager.recipient), String(managerUser));
    assert.equal(toManager.recipientRole, "user");
    assert.match(toManager.message, /Asha Rao applied for Earned leave 14 Dec 2026 to 15 Dec 2026 \(2 days\)/);
    const [toHr] = build({ event: "submitted", leave: leave(), actorUserId: applicantUser });
    assert.equal(toHr.recipientRole, "hr");
    assert.equal(toHr.recipient, null);
  });

  test("approved / rejected: to the applicant, with paid and LOP days", () => {
    const [approved] = build({ event: "approved", leave: leave(), actorUserId: managerUser });
    assert.equal(String(approved.recipient), String(applicantUser));
    assert.match(approved.message, /1 day paid, 1 day loss of pay/);
    const [rejected] = build({ event: "rejected", leave: leave({ reviewNote: "Busy week" }), actorUserId: hrUser, override: true });
    assert.equal(rejected.title, "Leave rejected by HR");
    assert.match(rejected.message, /Note: Busy week/);
  });

  test("cancelled: to whoever approved it, and to the applicant", () => {
    const [toApprover, toApplicant] = build({ event: "cancelled", leave: leave({ reviewedBy: hrUser }), approverUserId: managerUser, wasApproved: true });
    assert.equal(String(toApprover.recipient), String(hrUser));
    assert.match(toApprover.message, /cancelled approved Earned leave/);
    assert.equal(String(toApplicant.recipient), String(applicantUser));
    assert.match(toApplicant.message, /1 day returned to the balance/);
  });

  test("nobody is notified about their own action", () => {
    const sent = build({ event: "cancelled", leave: leave(), approverUserId: managerUser, actorUserId: applicantUser });
    assert.deepEqual(sent.map((n) => String(n.recipient)), [String(managerUser)]);
  });

  test("the inbox: own notifications; with notification.read also the shared HR inbox", () => {
    const user = { _id: id(), role: "hr" };
    assert.deepEqual(inboxFilter(user), { recipient: user._id }, "the role name alone is not enough");
    assert.deepEqual(inboxFilter(user, ["notification.read"]), { $or: [{ recipientRole: "hr", recipient: null }, { recipient: user._id }] });
  });

  test("balance scope: leave.org.read sees everyone, otherwise reports only", async () => {
    const { balanceScope } = await import("../src/modules/leave/services/leavePolicyService.js");
    const reports = [id(), id()];
    assert.equal(await balanceScope(["leave.org.read"], null), null);
    assert.deepEqual(await balanceScope(["leave.team.read"], { _id: id() }, async () => reports), reports.map(String));
    await assert.rejects(balanceScope(["leave.team.read"], null), (error) => error.statusCode === 403);
  });
});

describe("comp-off mismatch: HR is told when a credited day is corrected down", () => {
  const employee = { _id: id(), employeeId: "E-7", personal: { firstName: "Ravi", lastName: "K" } };
  const attendance = id();
  const lowered = [{ attendance, employee: employee._id, date: "2026-12-06", worth: 0.5, credited: 1 }];
  const employees = new Map([[String(employee._id), employee]]);

  test("to the HR inbox, with the day, the new worth and what was credited", async () => {
    const { buildCompOffMismatchNotifications } = await import("../src/modules/leave/services/leaveNotifications.js");
    const [notification] = buildCompOffMismatchNotifications(lowered, employees);
    assert.equal(notification.type, "COMP_OFF_MISMATCH");
    assert.equal(notification.recipientRole, "hr");
    assert.equal(notification.recipient, null);
    assert.equal(notification.attendance, attendance);
    assert.deepEqual({ ...notification.data }, { employeeName: "Ravi K", employeeCode: "E-7", attendanceDate: "2026-12-06", compOffWorth: 0.5, compOffCredited: 1 });
    assert.match(notification.message, /Ravi K's 6 Dec 2026 .* now worth 0.5 .* but 1 was credited/);
  });

  test("once per day and worth", async () => {
    const { buildCompOffMismatchNotifications } = await import("../src/modules/leave/services/leaveNotifications.js");
    assert.deepEqual(buildCompOffMismatchNotifications(lowered, employees, new Set([`${attendance}|0.5`])), []);
    assert.equal(buildCompOffMismatchNotifications([{ ...lowered[0], worth: 0 }], employees, new Set([`${attendance}|0.5`])).length, 1);
  });

  test("the model accepts it", async () => {
    const { default: Notification } = await import("../src/modules/notifications/models/Notification.js");
    const { buildCompOffMismatchNotifications } = await import("../src/modules/leave/services/leaveNotifications.js");
    const [notification] = buildCompOffMismatchNotifications(lowered, employees);
    assert.equal(new Notification(notification).validateSync(), undefined);
  });
});
