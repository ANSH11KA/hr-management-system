// Leave policy (docs/LEAVE_POLICY.md): leave types, allocation, balances,
// EL accrual and backfill, comp-off, cancelling, no sandwich rule, the LOP
// feed, re-evaluation and adjustments. No database access.
import { describe, test } from "node:test";
import assert from "node:assert/strict";

import {
  DEFAULT_LEAVE_TYPES,
  LEGACY_LEAVE_TYPES,
  mergeWithDefaults,
  typeCodeOf,
  validateLeaveTypeUpdate,
} from "../src/modules/leave/services/leaveTypeRules.js";
import {
  accruesLeave,
  allocateDays,
  allocationKey,
  assertCanCancel,
  balancesFromLedger,
  compOffCreditKey,
  compOffWorth,
  firstCreditMonth,
  isDayFinal,
  leaveDayBreakdown,
  leaveWorkingDays,
  lopForMonth,
  monthlyCreditKey,
  monthsBetween,
  planCompOffCredit,
  planCompOffBatch,
  planMonthlyCreditBatch,
  planMonthlyCredits,
  planReevaluation,
  validateAdjustment,
  validatePolicyStartDate,
} from "../src/modules/leave/services/leaveRules.js";
import { makeCalendar } from "../src/modules/attendance/services/workCalendar.js";
import { DEFAULT_SHIFT, isLateCheckIn, statusForMinutes } from "../src/modules/attendance/services/shiftRules.js";

const types = mergeWithDefaults();
const EL = types.get("EL");
const CL = types.get("CL");
const SL = types.get("SL");
const LOP = types.get("LOP");

// December 2026: the 1st is a Tuesday; Sundays are 6, 13, 20, 27.
const calendar = makeCalendar({ holidays: [{ date: "2026-12-25", name: "Christmas" }] });
const ist = (date, end = false) => new Date(`${date}T${end ? "23:59:59.999" : "00:00:00.000"}+05:30`);
const leave = (fields) => ({
  _id: fields._id || "L1",
  leaveType: "EL",
  dayType: "FullDay",
  paidDays: 0,
  ...fields,
  startDate: ist(fields.startDate),
  endDate: ist(fields.endDate || fields.startDate, true),
});

const statusOf = (fn) => {
  try {
    fn();
  } catch (error) {
    return error.statusCode;
  }
  return 0;
};

describe("attendance day rules", () => {
  test("< 4h Absent, 4h to < 8h Half day, >= 8h Full day", () => {
    assert.equal(statusForMinutes(0), "Absent");
    assert.equal(statusForMinutes(239), "Absent");
    assert.equal(statusForMinutes(240), "Half Day");
    assert.equal(statusForMinutes(479), "Half Day");
    assert.equal(statusForMinutes(480), "Present");
    assert.equal(statusForMinutes(600), "Present");
  });

  test("late means checking in after 9:45", () => {
    assert.equal(isLateCheckIn(9 * 60 + 45, DEFAULT_SHIFT), false);
    assert.equal(isLateCheckIn(9 * 60 + 46, DEFAULT_SHIFT), true);
  });

  test("lates are never LOP", () => {
    const result = lopForMonth({
      month: "2026-12",
      today: "2026-12-03",
      calendar,
      records: [
        { date: "2026-12-01", status: "Late" },
        { date: "2026-12-02", status: "Present", isLate: true },
      ],
    });
    assert.equal(result.lopDays, 0);
  });
});

describe("leave types", () => {
  test("EL: paid, +1 a month, 15th cutoff, unlimited carry forward, whole balance at once, probation included", () => {
    assert.equal(EL.paid, true);
    assert.equal(EL.accrual.kind, "monthly");
    assert.equal(EL.accrual.monthlyDays, 1);
    assert.equal(EL.accrual.joiningCutoffDay, 15);
    assert.deepEqual({ ...EL.carryForward }, { enabled: true, maxDays: null });
    assert.equal(EL.maxDaysPerRequest, null);
    assert.equal(EL.allowNegative, false);
    assert.equal(EL.includeProbation, true);
  });

  test("CL comp-off: paid, earned on off days (0.5 / 1), never expires", () => {
    assert.equal(CL.name, "Comp-off");
    assert.equal(CL.paid, true);
    assert.equal(CL.accrual.kind, "comp_off");
    assert.equal(CL.accrual.halfDayWorth, 0.5);
    assert.equal(CL.accrual.fullDayWorth, 1);
    assert.equal(CL.expiresAfterDays, null);
  });

  test("SL and LOP are unpaid", () => {
    assert.equal(SL.paid, false);
    assert.equal(LOP.paid, false);
    assert.deepEqual(DEFAULT_LEAVE_TYPES.map((item) => item.code), ["EL", "CL", "SL", "LOP"]);
  });

  test("legacy request types map to codes; ledger entries without a type are EL", () => {
    assert.deepEqual({ ...LEGACY_LEAVE_TYPES }, { Earned: "EL", Casual: "EL", Sick: "SL", Unpaid: "LOP" });
    assert.equal(typeCodeOf("Casual"), "EL");
    assert.equal(typeCodeOf("CL"), "CL");
    assert.equal(typeCodeOf(null), "EL");
  });

  test("HR's documents override the defaults, in sort order", () => {
    const merged = mergeWithDefaults([{ code: "SL", name: "Sick (paid)", paid: true, sortOrder: 3 }, { code: "ML", name: "Maternity", paid: true, sortOrder: 5 }]);
    assert.deepEqual([...merged.keys()], ["EL", "CL", "SL", "LOP", "ML"]);
    assert.equal(merged.get("SL").paid, true);
  });

  test("validateLeaveTypeUpdate sets only allowed fields and checks them", () => {
    assert.deepEqual(validateLeaveTypeUpdate({ name: " Earned ", paid: true, accrual: { monthlyDays: 1.5 }, carryForward: { maxDays: null } }), {
      name: "Earned",
      paid: true,
      "accrual.monthlyDays": 1.5,
      "carryForward.maxDays": null,
    });
    assert.equal(statusOf(() => validateLeaveTypeUpdate({ code: "XX" })), 400, "the code can't change");
    try {
      validateLeaveTypeUpdate({ paid: "yes", accrual: { kind: "weekly", monthlyDays: 0.3 } });
      assert.fail("expected an error");
    } catch (error) {
      assert.deepEqual(Object.keys(error.fields).sort(), ["accrual.kind", "accrual.monthlyDays", "paid"]);
    }
  });
});

describe("allocation: requested paid days beyond the balance become LOP", () => {
  test("paid types use the balance", () => {
    assert.deepEqual(allocateDays({ leaveType: EL, requestedDays: 5, balance: 3 }), { paidDays: 3, lopDays: 2 });
    assert.deepEqual(allocateDays({ leaveType: EL, requestedDays: 2, balance: 3 }), { paidDays: 2, lopDays: 0 });
    assert.deepEqual(allocateDays({ leaveType: CL, requestedDays: 1, balance: 0.5 }), { paidDays: 0.5, lopDays: 0.5 });
    assert.deepEqual(allocateDays({ leaveType: EL, requestedDays: 2, balance: 0 }), { paidDays: 0, lopDays: 2 });
    assert.deepEqual(allocateDays({ leaveType: EL, requestedDays: 2, balance: -1 }), { paidDays: 0, lopDays: 2 });
  });

  test("the whole balance can be taken at once", () => {
    assert.deepEqual(allocateDays({ leaveType: EL, requestedDays: 24, balance: 24 }), { paidDays: 24, lopDays: 0 });
  });

  test("SL and LOP are always LOP", () => {
    assert.deepEqual(allocateDays({ leaveType: SL, requestedDays: 3, balance: 10 }), { paidDays: 0, lopDays: 3 });
    assert.deepEqual(allocateDays({ leaveType: LOP, requestedDays: 0.5, balance: 10 }), { paidDays: 0, lopDays: 0.5 });
  });

  test("a type that allows a negative balance pays everything", () => {
    assert.deepEqual(allocateDays({ leaveType: { paid: true, allowNegative: true }, requestedDays: 4, balance: 1 }), { paidDays: 4, lopDays: 0 });
  });

  test("allocation keys keep the pre-version format for version 0", () => {
    assert.equal(allocationKey("abc", 0), "leave:abc");
    assert.equal(allocationKey("abc", 2), "leave:abc:allocation:2");
  });
});

describe("balances come from the ledger", () => {
  test("credits, debits, reversals and adjustments per leave type", () => {
    const balances = balancesFromLedger([
      { leaveType: "EL", balanceChange: 1 },
      { leaveType: "EL", balanceChange: 1 },
      { leaveType: "EL", balanceChange: -1.5 },
      { leaveType: "EL", balanceChange: 1.5 },
      { leaveType: "EL", balanceChange: -0.5 },
      { leaveType: "CL", balanceChange: 0.5 },
      { leaveType: "LOP", balanceChange: 0 },
      { balanceChange: -1 },
    ]);
    assert.equal(balances.get("EL"), 0.5);
    assert.equal(balances.get("CL"), 0.5);
    assert.equal(balances.get("LOP"), 0);
  });
});

describe("monthly EL credit and backfill", () => {
  test("joining on or before the 15th gets that month, else from next month", () => {
    assert.equal(firstCreditMonth("2026-03-15"), "2026-03");
    assert.equal(firstCreditMonth("2026-03-01"), "2026-03");
    assert.equal(firstCreditMonth("2026-03-16"), "2026-04");
    assert.equal(firstCreditMonth("2026-12-20"), "2027-01");
    assert.equal(firstCreditMonth(ist("2026-03-15")), "2026-03", "Date in IST");
  });

  test("12 credits a year: +1 on the 1st of every month", () => {
    const months = planMonthlyCredits({ joiningDate: "2024-06-10", policyStartDate: "2026-01-01", today: "2026-12-06" });
    assert.equal(months.length, 12);
    assert.equal(months[0], "2026-01");
    assert.equal(months[11], "2026-12");
  });

  test("backfill starts at max(policy start, joining)", () => {
    assert.deepEqual(planMonthlyCredits({ joiningDate: "2026-09-10", policyStartDate: "2026-01-01", today: "2026-12-06" }), ["2026-09", "2026-10", "2026-11", "2026-12"]);
    assert.deepEqual(planMonthlyCredits({ joiningDate: "2026-09-20", policyStartDate: "2026-01-01", today: "2026-12-06" }), ["2026-10", "2026-11", "2026-12"]);
    assert.deepEqual(planMonthlyCredits({ joiningDate: "2020-01-01", policyStartDate: "2026-11-15", today: "2026-12-06" }), ["2026-11", "2026-12"]);
  });

  test("idempotent: months already credited are skipped", () => {
    const months = planMonthlyCredits({
      joiningDate: "2020-01-01",
      policyStartDate: "2026-10-01",
      today: "2026-12-06",
      creditedMonths: new Set(["2026-10", "2026-12"]),
    });
    assert.deepEqual(months, ["2026-11"]);
    assert.equal(monthlyCreditKey("E1", "EL", "2026-11"), monthlyCreditKey("E1", "EL", "2026-11"));
    assert.notEqual(monthlyCreditKey("E1", "EL", "2026-11"), monthlyCreditKey("E2", "EL", "2026-11"));
  });

  test("an early joiner gets the month's EL on joining; nothing before joining or without a start date", () => {
    assert.deepEqual(planMonthlyCredits({ joiningDate: "2026-12-10", policyStartDate: "2026-01-01", today: "2026-12-10" }), ["2026-12"]);
    assert.deepEqual(planMonthlyCredits({ joiningDate: "2026-12-10", policyStartDate: "2026-01-01", today: "2026-12-09" }), []);
    assert.deepEqual(planMonthlyCredits({ joiningDate: "2026-12-16", policyStartDate: "2026-01-01", today: "2026-12-20" }), []);
    assert.deepEqual(planMonthlyCredits({ joiningDate: "2026-01-01", policyStartDate: null, today: "2026-12-20" }), []);
  });

  test("active and probation employees accrue; others don't", () => {
    assert.equal(accruesLeave({ employmentStatus: "active" }, EL), true);
    assert.equal(accruesLeave({ employmentStatus: "probation" }, EL), true);
    assert.equal(accruesLeave({ employmentStatus: "probation" }, { ...EL, includeProbation: false }), false);
    assert.equal(accruesLeave({ employmentStatus: "terminated" }, EL), false);
    assert.equal(accruesLeave({ employmentStatus: "inactive" }, EL), false);
  });

  test("monthsBetween is inclusive and crosses years", () => {
    assert.deepEqual(monthsBetween("2026-11", "2027-02"), ["2026-11", "2026-12", "2027-01", "2027-02"]);
  });
});

describe("comp-off (CL) on worked_on_off_day", () => {
  const day = (fields) => ({
    _id: "A1",
    date: "2026-12-06",
    checkOutAt: new Date("2026-12-06T12:00:00Z"),
    flags: ["worked_on_off_day"],
    offDayReason: "weekly_off",
    status: "Present",
    ...fields,
  });

  test("Half day = 0.5, Full day = 1, on a weekly off or holiday", () => {
    assert.equal(compOffWorth(day({}), CL), 1);
    assert.equal(compOffWorth(day({ status: "Late" }), CL), 1);
    assert.equal(compOffWorth(day({ status: "Half Day" }), CL), 0.5);
    assert.equal(compOffWorth(day({ offDayReason: "holiday", status: "Half Day" }), CL), 0.5);
    assert.equal(compOffWorth(day({ status: "Absent" }), CL), 0);
  });

  test("only for worked_on_off_day, and not for working on approved leave", () => {
    assert.equal(compOffWorth(day({ flags: [] }), CL), 0);
    assert.equal(compOffWorth(day({ offDayReason: "leave" }), CL), 0);
  });

  test("credited once the day is final (over and checked out)", () => {
    assert.equal(isDayFinal(day({}), "2026-12-07"), true);
    assert.equal(isDayFinal(day({}), "2026-12-06"), false, "the day isn't over");
    assert.equal(isDayFinal(day({ checkOutAt: null }), "2026-12-08"), false, "no check-out yet");
    assert.equal(isDayFinal(day({ shiftSnapshot: { isNightShift: true } }), "2026-12-07"), false, "a night shift gets a day more");
    assert.equal(isDayFinal(day({ shiftSnapshot: { isNightShift: true } }), "2026-12-08"), true);
    assert.deepEqual(planCompOffCredit({ record: day({}), leaveType: CL, today: "2026-12-06" }), { worth: 0, credit: 0, lowered: false, final: false });
  });

  test("idempotent; a later full-day approval tops up the half day", () => {
    assert.equal(planCompOffCredit({ record: day({}), leaveType: CL, today: "2026-12-07" }).credit, 1);
    assert.equal(planCompOffCredit({ record: day({}), leaveType: CL, today: "2026-12-07", alreadyCredited: 1 }).credit, 0);
    assert.equal(planCompOffCredit({ record: day({}), leaveType: CL, today: "2026-12-07", alreadyCredited: 0.5 }).credit, 0.5);
    const lowered = planCompOffCredit({ record: day({ status: "Half Day" }), leaveType: CL, today: "2026-12-07", alreadyCredited: 1 });
    assert.equal(lowered.credit, 0);
    assert.equal(lowered.lowered, true, "never debited automatically");
    assert.notEqual(compOffCreditKey("A1", 0.5), compOffCreditKey("A1", 1));
  });
});

describe("cancelling", () => {
  test("pending any time; approved only before it starts", () => {
    assert.doesNotThrow(() => assertCanCancel(leave({ status: "Pending", startDate: "2026-12-01" }), "2026-12-06"));
    assert.doesNotThrow(() => assertCanCancel(leave({ status: "Approved", startDate: "2026-12-07" }), "2026-12-06"));
    assert.equal(statusOf(() => assertCanCancel(leave({ status: "Approved", startDate: "2026-12-06" }), "2026-12-06")), 409, "starts today");
    assert.equal(statusOf(() => assertCanCancel(leave({ status: "Approved", startDate: "2026-12-01" }), "2026-12-06")), 409);
    assert.equal(statusOf(() => assertCanCancel(leave({ status: "Rejected", startDate: "2026-12-10" }), "2026-12-06")), 409);
  });
});

describe("no sandwich rule", () => {
  test("weekly offs and holidays inside a leave are not counted", () => {
    const days = leaveWorkingDays(calendar, leave({ startDate: "2026-12-05", endDate: "2026-12-07" }));
    assert.deepEqual(days.map((item) => item.date), ["2026-12-05", "2026-12-07"]);
    const christmas = leaveWorkingDays(calendar, leave({ startDate: "2026-12-24", endDate: "2026-12-28" }));
    assert.deepEqual(christmas.map((item) => item.date), ["2026-12-24", "2026-12-26", "2026-12-28"]);
  });

  test("a half day counts 0.5, and nothing on an off day", () => {
    assert.deepEqual(leaveWorkingDays(calendar, leave({ startDate: "2026-12-07", dayType: "HalfDay" })), [{ date: "2026-12-07", days: 0.5 }]);
    assert.deepEqual(leaveWorkingDays(calendar, leave({ startDate: "2026-12-06", dayType: "HalfDay" })), []);
  });

  test("paid days are the earliest; the rest is LOP", () => {
    const days = leaveDayBreakdown(calendar, leave({ startDate: "2026-12-07", endDate: "2026-12-09", paidDays: 1.5 }));
    assert.deepEqual(days, [
      { date: "2026-12-07", days: 1, paid: 1, lop: 0 },
      { date: "2026-12-08", days: 1, paid: 0.5, lop: 0.5 },
      { date: "2026-12-09", days: 1, paid: 0, lop: 1 },
    ]);
  });
});

describe("LOP feed", () => {
  const today = "2026-12-12";
  // Every past working day present unless a test says otherwise
  // (null = no record).
  const presentExcept = (except = {}) => {
    const records = [];
    for (let d = 1; d <= 11; d += 1) {
      const date = `2026-12-${String(d).padStart(2, "0")}`;
      if (!calendar.isWorkingDay(date) || except[date] === null) continue;
      records.push({ date, status: except[date] || "Present" });
    }
    return records;
  };

  test("LOP days from unpaid leave, including the LOP part of paid leave", () => {
    const result = lopForMonth({
      month: "2026-12",
      today,
      calendar,
      leaves: [
        leave({ _id: "S", leaveType: "SL", startDate: "2026-12-01", endDate: "2026-12-02" }),
        leave({ _id: "E", leaveType: "EL", startDate: "2026-12-03", endDate: "2026-12-04", paidDays: 1 }),
        leave({ _id: "F", leaveType: "LOP", startDate: "2026-12-30", endDate: "2026-12-31" }),
      ],
      records: presentExcept({ "2026-12-01": null, "2026-12-02": null, "2026-12-03": null, "2026-12-04": null }),
    });
    assert.equal(result.leaveLopDays, 5, "2 SL + 1 EL beyond the balance + 2 LOP");
    assert.deepEqual(
      result.days.map((d) => d.date),
      ["2026-12-01", "2026-12-02", "2026-12-04", "2026-12-30", "2026-12-31"]
    );
    assert.equal(result.absentDays, 0, "days on leave are not also absent");
    assert.equal(result.lopDays, 5);
  });

  test("Absent working days count: no record, or an Absent record", () => {
    const result = lopForMonth({
      month: "2026-12",
      today,
      calendar,
      records: presentExcept({ "2026-12-07": null, "2026-12-08": "Absent" }),
    });
    assert.equal(result.absentDays, 2);
    assert.deepEqual(result.days.map((d) => [d.date, d.reason]), [["2026-12-07", "absent"], ["2026-12-08", "absent"]]);
  });

  test("a half-day leave covers half an absent day", () => {
    const result = lopForMonth({
      month: "2026-12",
      today,
      calendar,
      leaves: [leave({ startDate: "2026-12-07", dayType: "HalfDay", halfDaySession: "FirstHalf", paidDays: 0.5 })],
      records: presentExcept({ "2026-12-07": null }),
    });
    assert.equal(result.leaveLopDays, 0);
    assert.equal(result.absentDays, 0.5);
  });

  test("weekly offs, holidays, today, future days and days before joining are never absent", () => {
    const result = lopForMonth({
      month: "2026-12",
      today: "2026-12-28",
      joiningDate: "2026-12-24",
      calendar,
      records: [{ date: "2026-12-24", status: "Present" }],
    });
    // 25 holiday, 26 Saturday (absent), 27 Sunday, 28 today.
    assert.deepEqual(result.days.map((d) => d.date), ["2026-12-26"]);
  });

  test("no absences after the last working date", () => {
    const result = lopForMonth({ month: "2026-12", today, lastWorkingDate: "2026-12-08", calendar, records: presentExcept({ "2026-12-08": null, "2026-12-09": null, "2026-12-10": null }) });
    assert.deepEqual(result.days.map((d) => d.date), ["2026-12-08"]);
  });

  test("a Half day without leave is 0.5 LOP", () => {
    const result = lopForMonth({ month: "2026-12", today, calendar, records: presentExcept({ "2026-12-09": "Half Day" }) });
    assert.equal(result.halfDays, 1);
    assert.equal(result.halfDayLopDays, 0.5);
    assert.equal(result.lopDays, 0.5);
    assert.deepEqual(result.days, [{ date: "2026-12-09", days: 0.5, reason: "half_day" }]);
  });

  test("a Half day with approved half-day leave (paid) is covered, not counted twice", () => {
    const result = lopForMonth({
      month: "2026-12",
      today,
      calendar,
      leaves: [leave({ startDate: "2026-12-09", dayType: "HalfDay", halfDaySession: "SecondHalf", paidDays: 0.5 })],
      records: presentExcept({ "2026-12-09": "Half Day" }),
    });
    assert.equal(result.halfDayLopDays, 0);
    assert.equal(result.lopDays, 0);
  });

  test("a Half day with half-day leave and no balance: LOP once, through the leave", () => {
    const result = lopForMonth({
      month: "2026-12",
      today,
      calendar,
      leaves: [leave({ leaveType: "EL", startDate: "2026-12-09", dayType: "HalfDay", halfDaySession: "SecondHalf", paidDays: 0 })],
      records: presentExcept({ "2026-12-09": "Half Day" }),
    });
    assert.equal(result.leaveLopDays, 0.5);
    assert.equal(result.halfDayLopDays, 0);
    assert.equal(result.lopDays, 0.5);
  });

  test("a Half day worked on approved full-day leave is not LOP", () => {
    const result = lopForMonth({
      month: "2026-12",
      today,
      calendar,
      leaves: [leave({ startDate: "2026-12-09", paidDays: 1 })],
      records: presentExcept({ "2026-12-09": "Half Day" }),
    });
    assert.equal(result.lopDays, 0);
  });

  test("an absent record on approved full-day leave is not counted twice", () => {
    const result = lopForMonth({
      month: "2026-12",
      today,
      calendar,
      leaves: [leave({ startDate: "2026-12-09", paidDays: 1 })],
      records: presentExcept({ "2026-12-09": "Absent" }),
    });
    assert.equal(result.lopDays, 0);
  });
});

describe("re-evaluating approved leave recorded as unpaid", () => {
  const approved = (fields) => leave({ status: "Approved", requestedDays: fields.unpaidDays + (fields.paidDays || 0), ...fields });

  test("earliest first, while the balance lasts; unpaid types stay LOP", () => {
    const changes = planReevaluation({
      types,
      balances: new Map([["EL", 3]]),
      leaves: [
        approved({ _id: "B", startDate: "2026-11-10", unpaidDays: 2 }),
        approved({ _id: "A", startDate: "2026-10-05", unpaidDays: 2 }),
        approved({ _id: "S", leaveType: "SL", startDate: "2026-09-01", unpaidDays: 2 }),
        approved({ _id: "P", startDate: "2026-09-02", unpaidDays: 0, paidDays: 1 }),
      ],
    });
    assert.deepEqual(
      changes.map((c) => [c.leaveId, c.before, c.after]),
      [
        ["A", { paidDays: 0, unpaidDays: 2 }, { paidDays: 2, unpaidDays: 0 }],
        ["B", { paidDays: 0, unpaidDays: 2 }, { paidDays: 1, unpaidDays: 1 }],
      ]
    );
  });

  test("legacy Casual and Earned use EL; no balance, no change", () => {
    const leaves = [approved({ _id: "C", leaveType: "Casual", startDate: "2026-10-05", paidDays: 1, unpaidDays: 1 })];
    assert.equal(planReevaluation({ types, balances: new Map([["EL", 1]]), leaves })[0].after.paidDays, 2);
    assert.deepEqual(planReevaluation({ types, balances: new Map([["EL", 0]]), leaves }), []);
    assert.deepEqual(planReevaluation({ types, balances: new Map([["EL", -2]]), leaves }), []);
  });
});

describe("HR adjustments and policy start date", () => {
  test("signed whole or half days with a reason", () => {
    assert.deepEqual(validateAdjustment({ leaveType: "el", days: 2.5, reason: "Opening balance" }, { types }), { leaveType: "EL", days: 2.5, reason: "Opening balance" });
    assert.equal(validateAdjustment({ leaveType: "CL", days: -1, reason: "Correction" }, { types, currentBalance: 1 }).days, -1);
    const fields = (body, options = {}) => {
      try {
        validateAdjustment(body, { types, ...options });
      } catch (error) {
        assert.equal(error.statusCode, 400);
        return Object.keys(error.fields).sort();
      }
      assert.fail("expected an error");
    };
    assert.deepEqual(fields({ leaveType: "XX", days: 0, reason: "" }), ["days", "leaveType", "reason"]);
    assert.deepEqual(fields({ leaveType: "SL", days: 1, reason: "Opening" }), ["leaveType"], "unpaid types have no balance");
    assert.deepEqual(fields({ leaveType: "EL", days: 0.3, reason: "Opening" }), ["days"]);
    assert.deepEqual(fields({ leaveType: "EL", days: -2, reason: "Correction" }, { currentBalance: 1 }), ["days"], "not below zero");
  });

  test("policy start date: valid and not in the future", () => {
    assert.equal(validatePolicyStartDate("2026-04-01", "2026-12-06"), "2026-04-01");
    assert.equal(statusOf(() => validatePolicyStartDate("2026-12-07", "2026-12-06")), 400);
    assert.equal(statusOf(() => validatePolicyStartDate("1 April", "2026-12-06")), 400);
  });
});

describe("credit job planning", () => {
  test("monthly EL for many employees: idempotent, eligible only", () => {
    const employees = [
      { _id: "A", joiningDate: "2026-01-01", employmentStatus: "active" },
      { _id: "B", joiningDate: "2026-11-20", employmentStatus: "probation" },
      { _id: "C", joiningDate: "2026-01-01", employmentStatus: "terminated" },
      { _id: "D", joiningDate: "2026-01-01", employmentStatus: "active" },
    ];
    const plans = planMonthlyCreditBatch({
      employees,
      creditedByEmployee: new Map([["A", new Set(["2026-11"])], ["D", new Set(["2026-11", "2026-12"])]]),
      leaveType: EL,
      policyStartDate: "2026-11-01",
      today: "2026-12-01",
    });
    assert.deepEqual(plans.map((p) => [p.employee._id, p.months, p.days]), [["A", ["2026-12"], 1], ["B", ["2026-12"], 1]]);
  });

  test("nothing without a policy start date or for an inactive type", () => {
    const employees = [{ _id: "A", joiningDate: "2026-01-01", employmentStatus: "active" }];
    assert.deepEqual(planMonthlyCreditBatch({ employees, leaveType: EL, policyStartDate: null, today: "2026-12-01" }), []);
    assert.deepEqual(planMonthlyCreditBatch({ employees, leaveType: { ...EL, isActive: false }, policyStartDate: "2026-01-01", today: "2026-12-01" }), []);
    assert.deepEqual(planMonthlyCreditBatch({ employees, leaveType: CL, policyStartDate: "2026-01-01", today: "2026-12-01" }), []);
  });

  test("comp-off for many days: credits, top-ups and lowered days", () => {
    const record = (id, fields) => ({ _id: id, employee: "E", date: "2026-12-06", checkOutAt: new Date(), flags: ["worked_on_off_day"], offDayReason: "weekly_off", status: "Present", ...fields });
    const { credits, lowered } = planCompOffBatch({
      records: [
        record("R1", {}),
        record("R2", { status: "Half Day" }),
        record("R3", {}),
        record("R4", { status: "Half Day" }),
        record("R5", { employee: "X" }),
        record("R6", { date: "2026-12-07" }),
      ],
      creditedByAttendance: new Map([["R3", 0.5], ["R4", 1]]),
      employeesById: new Map([["E", { employmentStatus: "active" }], ["X", { employmentStatus: "terminated" }]]),
      leaveType: CL,
      today: "2026-12-07",
    });
    assert.deepEqual(credits.map((c) => [c.record._id, c.worth, c.credit]), [["R1", 1, 1], ["R2", 0.5, 0.5], ["R3", 1, 0.5]]);
    assert.deepEqual(lowered.map((l) => l.record._id), ["R4"]);
  });
});
