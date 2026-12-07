// Locked months: corrections still go through their approval; the locked
// run never changes; the pay difference is carried into the next run as
// an arrears or recovery line naming the dates and reason.
import { afterEach, describe, mock, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import mongoose from "mongoose";

import { datesBetween, leaveDates, recordLockedChange } from "../src/modules/payroll/services/lockedChanges.js";
import { carryOverLine, computeCarryOvers, monthLabel } from "../src/modules/payroll/services/carryOverService.js";
import { afterLock, lockRun, runInputs } from "../src/modules/payroll/services/runService.js";
import { payrollLock } from "../src/modules/payroll/services/payrollLock.js";
import { calculatePayslip } from "../src/modules/payroll/services/payrollEngine.js";
import Employee from "../src/modules/employees/models/Employee.js";
import PayrollCarryOver from "../src/modules/payroll/models/PayrollCarryOver.js";
import PayrollRun from "../src/modules/payroll/models/PayrollRun.js";
import PayrollEntry from "../src/modules/payroll/models/PayrollEntry.js";

const oid = () => new mongoose.Types.ObjectId();
const R = (rupees) => Math.round(rupees * 100);
const chain = (value) => {
  const q = {};
  for (const m of ["select", "populate", "lean", "sort", "session", "limit"]) q[m] = () => q;
  q.then = (resolve, reject) => Promise.resolve(value).then(resolve, reject);
  return q;
};
const settings = { prorationBasis: "calendar", rounding: { mode: "half_up", step: 100 }, paymentDay: 1 };
// The ₹6,00,000 payslip of November (30 days), locked with 2 LOP days.
const lockedEntry = {
  attendance: { lopDays: 2 },
  result: { days: { employed: 30, basis: 30 } },
  assignment: { earnings: [["BASIC", 24100], ["HRA", 9640], ["CONVEYANCE", 1600], ["SPECIAL", 12860]].map(([code, a]) => ({ code, name: code, amount: R(a) })) },
};

afterEach(() => mock.restoreAll());

describe("recording changes in locked months", () => {
  test("dates of a leave in IST, across a month end", () => {
    assert.deepEqual(datesBetween("2026-11-29", "2026-12-02"), ["2026-11-29", "2026-11-30", "2026-12-01", "2026-12-02"]);
    assert.deepEqual(leaveDates({ startDate: new Date("2026-11-30T00:00:00+05:30"), endDate: new Date("2026-12-01T00:00:00+05:30") }), ["2026-11-30", "2026-12-01"]);
  });

  test("only the locked months are recorded, one record per month, in the caller's transaction", async () => {
    const employee = { _id: oid(), company: oid() };
    mock.method(Employee, "findById", () => chain(employee));
    mock.method(payrollLock, "isMonthLocked", async (company, month) => month === "2026-11");
    let created = null;
    let options = null;
    mock.method(PayrollCarryOver, "create", async (docs, opts) => {
      created = docs;
      options = opts;
      return docs;
    });
    const session = { id: "s" };
    await recordLockedChange({ employee: employee._id, dates: ["2026-11-29", "2026-11-30", "2026-12-01"], source: "leave_approval", reason: "Leave approved", by: oid() }, session);
    assert.equal(created.length, 1);
    assert.equal(created[0].month, "2026-11");
    assert.deepEqual(created[0].dates, ["2026-11-29", "2026-11-30"]);
    assert.equal(options.session, session);

    created = null;
    mock.method(payrollLock, "isMonthLocked", async () => false);
    assert.deepEqual(await recordLockedChange({ employee: employee._id, dates: ["2026-12-01"], source: "regularisation" }), []);
    assert.equal(created, null);
  });

  test("the attendance and leave services record the change after their approval, inside the transaction", () => {
    const read = (path) => fs.readFileSync(new URL(path, import.meta.url), "utf8").replace(/\r\n/g, "\n");
    const regularisation = read("../src/modules/attendance/services/regularisationService.js");
    assert.match(regularisation, /if \(status === "Approved"\) \{\n\s+\/\/ In a locked payroll month[^\n]*\n\s+await recordLockedChange\(\{ employee: request\.employee, dates: \[request\.date\], source: "regularisation"[^\n]*session\);/);
    assert.match(regularisation, /source: "manual_entry"[^\n]*\}, session\);/);
    const leave = read("../src/modules/leave/services/leaveService.js");
    assert.equal((leave.match(/source: "leave_approval"[^\n]*\}, session\);/g) || []).length, 2);
    assert.match(leave, /source: "leave_override"[^\n]*\}, session\);/);
    assert.match(read("../src/modules/leave/services/leavePolicyService.js"), /source: "leave_reevaluation"[^\n]*\}, session\);/);
  });
});

describe("the carry-over line", () => {
  test("arrears: 1 day less LOP in Nov = ₹804 + ₹322 + ₹54 + ₹428 = ₹1,608, naming the date and reason", () => {
    const line = carryOverLine({ month: "2026-11", lockedEntry, settings, lopPaid: 2, lopNow: 1, records: [{ _id: oid(), dates: ["2026-11-14"], reason: "Forgot to check in", source: "regularisation" }] });
    assert.equal(line.amount, R(1608));
    assert.equal(line.label, "Arrears for Nov 2026 (14): 1 day less LOP, Forgot to check in");
  });

  test("recovery: 1 day more LOP = -₹1,606 (803 + 321 + 53 + 429)", () => {
    const line = carryOverLine({ month: "2026-11", lockedEntry, settings, lopPaid: 0, lopNow: 1, records: [{ _id: oid(), dates: ["2026-11-20"], source: "leave_override" }] });
    assert.equal(line.amount, -R(1606));
    assert.match(line.label, /^Recovery for Nov 2026 \(20\): 1 day more LOP, leave decision changed$/);
  });

  test("no pay difference: amount 0, and the engine adds no line for it", () => {
    const line = carryOverLine({ month: "2026-11", lockedEntry, settings, lopPaid: 2, lopNow: 2, records: [{ _id: oid(), dates: ["2026-11-14"], source: "regularisation" }] });
    assert.equal(line.amount, 0);
    const slip = calculatePayslip({ month: "2026-12", settings, employee: { joiningDate: "2020-01-01", workState: "Goa" }, assignment: { earnings: [{ code: "BASIC", name: "Basic", amount: R(1000) }] }, components: new Map(), carryOvers: [line] });
    assert.ok(!slip.earnings.some((e) => e.code === "ARREARS") && !slip.deductions.some((d) => d.code === "RECOVERY"));
    assert.equal(monthLabel("2027-02"), "Feb 2027");
  });

  test("the next run: LOP now from the feed, against the locked run or the last carry-over already paid", async () => {
    const company = oid();
    const employee = { _id: oid(), company };
    const records = [{ _id: oid(), employee: employee._id, month: "2026-11", dates: ["2026-11-14"], source: "regularisation", reason: "" }];
    mock.method(PayrollCarryOver, "find", () => chain(records));
    mock.method(PayrollRun, "findOne", () => chain({ _id: oid(), snapshot: { settings } }));
    mock.method(PayrollEntry, "findOne", () => chain(lockedEntry));
    mock.method(Employee, "findById", () => chain(employee));
    mock.method(runInputs, "lop", async () => new Map([[String(employee._id), { lopDays: 1 }]]));
    // A first change was already paid: the locked month's LOP is now 1.5.
    mock.method(PayrollCarryOver, "findOne", () => chain({ lopAfter: 1.5 }));
    const lines = (await computeCarryOvers(company, "2026-12")).get(String(employee._id));
    assert.equal(lines.length, 1);
    assert.equal(lines[0].lopPaid, 1.5);
    assert.equal(lines[0].lopNow, 1);
    // Paid days 28.5 -> 29: 402 + 161 + 27 + 214.
    assert.equal(lines[0].amount, R(804));
    assert.match(lines[0].label, /^Arrears for Nov 2026 \(14\): 0\.5 days less LOP, regularised$/);
  });
});

describe("locking", () => {
  test("a run is locked only after its month has ended", async () => {
    const month = new Date().toISOString().slice(0, 7);
    mock.method(PayrollRun, "findById", () => chain({ _id: oid(), status: "approved", month }));
    await assert.rejects(lockRun(String(oid()), { _id: oid() }), (e) => e.statusCode === 409 && /once the month has ended/.test(e.message));
  });

  test("locking applies the carry-overs the run paid, with the new LOP baseline", async () => {
    const ids = [oid(), oid()];
    mock.method(PayrollEntry, "find", () => chain([{ carryOvers: [{ ids, lopNow: 1, amount: R(1608) }] }]));
    let update = null;
    mock.method(PayrollCarryOver, "updateMany", async (filter, u) => {
      update = { filter, u };
      return {};
    });
    const handler = afterLock.handlers.find((h) => /carryOvers/.test(String(h)));
    await handler({ _id: oid(), month: "2026-12" });
    assert.deepEqual(update.filter, { _id: { $in: ids }, status: "pending" });
    assert.equal(update.u.$set.status, "applied");
    assert.equal(update.u.$set.lopAfter, 1);
    assert.equal(update.u.$set.appliedMonth, "2026-12");
  });
});
