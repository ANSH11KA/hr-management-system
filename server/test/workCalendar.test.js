// Work calendar (weekly offs from Company.workingDays, holidays), leave-day
// counting and who may review a leave request. No database access.
import { describe, test } from "node:test";
import assert from "node:assert/strict";

import {
  DEFAULT_WORKING_DAYS,
  countWorkingDays,
  makeCalendar,
  workingDaysOf,
} from "../src/modules/attendance/services/workCalendar.js";
import { assertCanReviewLeave, countLeaveDays } from "../src/modules/leave/services/leaveService.js";
import { computeMissedDays } from "../src/shared/utils/rules.js";

// 2026-12-06 is a Sunday; 2026-12-07 Monday ... 2026-12-12 Saturday.
const SUN = "2026-12-06";
const MON = "2026-12-07";
const FRI = "2026-12-11";
const SAT = "2026-12-12";

describe("working days", () => {
  test("default is Monday to Saturday (Sunday off), as before", () => {
    assert.deepEqual([...DEFAULT_WORKING_DAYS], [1, 2, 3, 4, 5, 6]);
    const calendar = makeCalendar();
    assert.equal(calendar.isWorkingDay(SUN), false);
    assert.equal(calendar.isWorkingDay(SAT), true);
  });

  test("workingDaysOf reads Company.workingDays and falls back when missing or invalid", () => {
    assert.deepEqual(workingDaysOf({ workingDays: [1, 2, 3, 4, 5] }), [1, 2, 3, 4, 5]);
    assert.deepEqual(workingDaysOf({ workingDays: [5, 1, 1, "3"] }), [1, 3, 5]);
    for (const company of [null, {}, { workingDays: [] }, { workingDays: [9, -1] }]) {
      assert.deepEqual(workingDaysOf(company), [1, 2, 3, 4, 5, 6]);
    }
  });

  test("a five-day company has Saturday off", () => {
    const calendar = makeCalendar({ workingDays: workingDaysOf({ workingDays: [1, 2, 3, 4, 5] }) });
    assert.equal(calendar.isWeeklyOff(SAT), true);
    assert.equal(calendar.dayKind(SAT), "weekly_off");
    assert.equal(calendar.isWorkingDay(FRI), true);
  });

  test("holidays", () => {
    const calendar = makeCalendar({ holidays: [{ date: MON, name: "Founders' Day" }, { date: SUN, name: "On a Sunday" }] });
    assert.equal(calendar.dayKind(MON), "holiday");
    assert.equal(calendar.holidayOn(MON).name, "Founders' Day");
    assert.equal(calendar.isWorkingDay(MON), false);
    assert.equal(calendar.dayKind(SUN), "weekly_off", "a holiday on a weekly off reports the weekly off");
    assert.equal(calendar.holidayOn(FRI), null);
  });

  test("countWorkingDays is inclusive and skips offs and holidays", () => {
    const calendar = makeCalendar({ holidays: [{ date: "2026-12-09", name: "Holiday" }] });
    assert.equal(countWorkingDays(calendar, SUN, SAT), 5); // Mon-Sat minus Wednesday
    assert.equal(countWorkingDays(calendar, SUN, SUN), 0);
    assert.equal(countWorkingDays(calendar, SAT, SUN), 0, "empty range");
  });
});

describe("leave days", () => {
  const fiveDay = makeCalendar({ workingDays: [1, 2, 3, 4, 5], holidays: [{ date: "2026-12-09" }] });

  test("full days follow the company's calendar", () => {
    assert.equal(countLeaveDays(fiveDay, MON, "2026-12-13"), 4); // Mon, Tue, Thu, Fri
    assert.equal(countLeaveDays(makeCalendar(), MON, "2026-12-13"), 6); // Mon-Sat
  });

  test("half day: 0.5 on a working day, 0 otherwise, same start and end", () => {
    assert.equal(countLeaveDays(fiveDay, MON, MON, "HalfDay"), 0.5);
    assert.equal(countLeaveDays(fiveDay, SAT, SAT, "HalfDay"), 0);
    assert.equal(countLeaveDays(fiveDay, "2026-12-09", "2026-12-09", "HalfDay"), 0);
    assert.throws(() => countLeaveDays(fiveDay, MON, FRI, "HalfDay"), /same start and end/);
  });
});

describe("missed days use the calendar", () => {
  test("holidays and the company's weekly offs aren't absences", () => {
    const calendar = makeCalendar({ workingDays: [1, 2, 3, 4, 5], holidays: [{ date: "2026-12-02" }] });
    const { missed, workingDaysElapsed } = computeMissedDays({
      month: "2026-12",
      today: "2026-12-08",
      joiningDate: "2026-01-01",
      recordedDates: new Set(["2026-12-01"]),
      leaveDates: new Set(["2026-12-03"]),
      isWorkingDay: calendar.isWorkingDay,
    });
    // Dec 1 Tue recorded, Dec 2 holiday, Dec 3 leave, Dec 4 Fri absent,
    // Dec 5-6 weekend, Dec 7 Mon absent; Dec 8 is today.
    assert.equal(workingDaysElapsed, 4);
    assert.deepEqual(missed, [
      { date: "2026-12-07", status: "Absent" },
      { date: "2026-12-04", status: "Absent" },
      { date: "2026-12-03", status: "Leave" },
    ]);
  });
});

describe("who reviews a leave request", () => {
  const employee = "64b0000000000000000000e1";
  const manager = "64b0000000000000000000a1";
  const managersManager = "64b0000000000000000000a2";
  const hrPerson = "64b0000000000000000000f1";
  const forbidden = (pattern) => (error) => error.statusCode === 403 && pattern.test(error.message);

  test("a manager reviews their (indirect) reports", () => {
    assert.doesNotThrow(() =>
      assertCanReviewLeave({ leaveEmployeeId: employee, reviewerRole: "manager", reviewerEmployeeId: manager, subordinateIds: [employee] })
    );
    assert.throws(
      () => assertCanReviewLeave({ leaveEmployeeId: employee, reviewerRole: "manager", reviewerEmployeeId: manager, subordinateIds: [] }),
      forbidden(/reporting employees/)
    );
  });

  test("a manager's leave goes to their own manager", () => {
    assert.doesNotThrow(() =>
      assertCanReviewLeave({
        leaveEmployeeId: manager,
        reviewerRole: "manager",
        reviewerEmployeeId: managersManager,
        subordinateIds: [manager, employee],
      })
    );
  });

  test("HR reviews anyone else's leave, including a manager with no manager", () => {
    assert.doesNotThrow(() => assertCanReviewLeave({ leaveEmployeeId: manager, reviewerRole: "hr", reviewerEmployeeId: hrPerson }));
    assert.doesNotThrow(() => assertCanReviewLeave({ leaveEmployeeId: employee, reviewerRole: "hr" }), "HR without an employee profile");
  });

  test("nobody reviews their own leave", () => {
    assert.throws(
      () => assertCanReviewLeave({ leaveEmployeeId: manager, reviewerRole: "manager", reviewerEmployeeId: manager, subordinateIds: [manager] }),
      forbidden(/your own leave/)
    );
    assert.throws(
      () => assertCanReviewLeave({ leaveEmployeeId: hrPerson, reviewerRole: "hr", reviewerEmployeeId: hrPerson }),
      forbidden(/your own leave/)
    );
  });

  describe("an HR user's own leave", () => {
    const hrApplicant = "64b0000000000000000000f2";
    const hrsManager = "64b0000000000000000000a3";

    test("with a manager: their manager (or above) approves, other HR users can't", () => {
      const withManager = { leaveEmployeeId: hrApplicant, applicantIsHr: true, applicantHasManager: true };
      assert.doesNotThrow(() =>
        assertCanReviewLeave({ ...withManager, reviewerRole: "manager", reviewerEmployeeId: hrsManager, subordinateIds: [hrApplicant] })
      );
      assert.doesNotThrow(
        () => assertCanReviewLeave({ ...withManager, reviewerRole: "hr", reviewerEmployeeId: hrsManager, subordinateIds: [hrApplicant] }),
        "a manager who is also HR"
      );
      assert.throws(
        () => assertCanReviewLeave({ ...withManager, reviewerRole: "hr", reviewerEmployeeId: hrPerson, subordinateIds: [] }),
        forbidden(/approved by their manager/)
      );
      assert.throws(() => assertCanReviewLeave({ ...withManager, reviewerRole: "hr" }), forbidden(/approved by their manager/), "HR without a profile");
      assert.throws(
        () => assertCanReviewLeave({ ...withManager, reviewerRole: "manager", reviewerEmployeeId: manager, subordinateIds: [employee] }),
        forbidden(/approved by their manager/),
        "a manager outside their chain"
      );
    });

    test("without a manager: another HR user approves", () => {
      const noManager = { leaveEmployeeId: hrApplicant, applicantIsHr: true, applicantHasManager: false };
      assert.doesNotThrow(() => assertCanReviewLeave({ ...noManager, reviewerRole: "hr", reviewerEmployeeId: hrPerson }));
      assert.throws(
        () => assertCanReviewLeave({ ...noManager, reviewerRole: "manager", reviewerEmployeeId: manager, subordinateIds: [employee] }),
        forbidden(/reporting employees/)
      );
    });

    test("never themselves, with or without a manager", () => {
      for (const applicantHasManager of [true, false]) {
        assert.throws(
          () =>
            assertCanReviewLeave({
              leaveEmployeeId: hrApplicant,
              applicantIsHr: true,
              applicantHasManager,
              reviewerRole: "hr",
              reviewerEmployeeId: hrApplicant,
              subordinateIds: [hrApplicant],
            }),
          forbidden(/your own leave/)
        );
      }
    });
  });

  test("employees review nothing", () => {
    assert.throws(
      () => assertCanReviewLeave({ leaveEmployeeId: manager, reviewerRole: "employee", reviewerEmployeeId: employee }),
      forbidden(/reporting employees/)
    );
  });
});
