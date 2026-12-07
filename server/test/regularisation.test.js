// Attendance regularisation rules: input validation, what an approved
// request writes to the day, and who may review. No database access.
import { describe, test } from "node:test";
import assert from "node:assert/strict";

import {
  MANUAL_ENTRY_WINDOW_DAYS,
  REGULARISATION_WINDOW_DAYS,
  assertCanReviewFullDay,
  assertCanReviewRegularisation,
  canReviewRequest,
  istInstant,
  istTime,
  regularisedFields,
  validateRegularisationInput,
} from "../src/modules/attendance/services/regularisationRules.js";
import { DEFAULT_SHIFT } from "../src/modules/attendance/services/shiftRules.js";

const TODAY = "2026-12-10";
const ok = { date: "2026-12-09", checkIn: "09:30", checkOut: "18:30", reason: "Forgot to check out" };

const fieldsOf = (body, options = {}) => {
  try {
    validateRegularisationInput(body, { today: TODAY, ...options });
  } catch (error) {
    assert.equal(error.statusCode, 400);
    return error.fields;
  }
  assert.fail("expected a validation error");
};

describe("validateRegularisationInput", () => {
  test("turns IST times into instants", () => {
    const values = validateRegularisationInput(ok, { today: TODAY });
    assert.equal(values.date, "2026-12-09");
    assert.equal(values.checkInAt.toISOString(), "2026-12-09T04:00:00.000Z");
    assert.equal(values.checkOutAt.toISOString(), "2026-12-09T13:00:00.000Z");
    assert.equal(values.reason, "Forgot to check out");
  });

  test("only past days inside the window, not before joining", () => {
    assert.ok(fieldsOf({ ...ok, date: TODAY }).date);
    assert.ok(fieldsOf({ ...ok, date: "2026-12-11" }).date);
    assert.ok(fieldsOf({ ...ok, date: "2026-11-09" }).date, "31 days ago");
    assert.doesNotThrow(() => validateRegularisationInput({ ...ok, date: "2026-11-10" }, { today: TODAY }));
    assert.equal(REGULARISATION_WINDOW_DAYS, 30);
    assert.ok(fieldsOf(ok, { joiningDate: "2026-12-10" }).date);
    assert.ok(fieldsOf({ ...ok, date: "9 Dec" }).date);
  });

  test("times and reason are required and checked", () => {
    const fields = fieldsOf({ date: ok.date, checkIn: "9:30", checkOut: "", reason: "x" });
    assert.deepEqual(Object.keys(fields).sort(), ["checkIn", "checkOut", "reason"]);
    assert.ok(fieldsOf({ ...ok, reason: "x".repeat(501) }).reason);
  });

  test("check-out before check-in needs a night shift, which ends the next day", () => {
    assert.ok(fieldsOf({ ...ok, checkIn: "22:00", checkOut: "06:00" }).checkOut);
    assert.ok(fieldsOf({ ...ok, checkIn: "09:00", checkOut: "09:00" }).checkOut);
    const night = validateRegularisationInput({ ...ok, checkIn: "22:00", checkOut: "06:00" }, { today: TODAY, isNightShift: true });
    assert.equal(night.checkOutAt.toISOString(), "2026-12-10T00:30:00.000Z");
  });

  test("istTime is the inverse of istInstant", () => {
    assert.equal(istTime(istInstant("2026-12-09", "07:05")), "07:05");
    assert.equal(istTime(istInstant("2026-12-09", "23:59")), "23:59");
    assert.equal(istTime(null), "");
  });
});

describe("regularisedFields", () => {
  const at = (time, date = "2026-12-09") => istInstant(date, time);

  test("a missed punch becomes a full day and loses its flag", () => {
    const record = { checkInAt: at("09:30"), checkOutAt: null, lunchMinutes: 0, flags: ["missed_punch"] };
    const fields = regularisedFields({ record, checkInAt: at("09:30"), checkOutAt: at("18:30"), shift: DEFAULT_SHIFT });
    assert.equal(fields.totalMinutes, 540);
    assert.equal(fields.workingMinutes, 540);
    assert.equal(fields.status, "Present");
    assert.equal(fields.isLate, false);
    assert.deepEqual(fields.flags, []);
    assert.equal(fields.offDayReason, null);
  });

  test("keeps a lunch inside the new times, drops one outside", () => {
    const record = { lunchOutAt: at("13:00"), lunchInAt: at("14:00"), lunchMinutes: 60, flags: [] };
    const inside = regularisedFields({ record, checkInAt: at("09:30"), checkOutAt: at("18:30"), shift: DEFAULT_SHIFT });
    assert.equal(inside.lunchMinutes, 60);
    assert.equal(inside.workingMinutes, 480);
    const outside = regularisedFields({ record, checkInAt: at("14:30"), checkOutAt: at("19:00"), shift: DEFAULT_SHIFT });
    assert.equal(outside.lunchMinutes, 0);
    assert.equal(outside.lunchOutAt, null);
    assert.equal(outside.workingMinutes, 270);
    assert.equal(outside.status, "Half Day");
  });

  test("lateness by the shift; none on an off day, which gets the flag", () => {
    const late = regularisedFields({ checkInAt: at("10:00"), checkOutAt: at("19:00"), shift: DEFAULT_SHIFT });
    assert.equal(late.isLate, true);
    const offDay = regularisedFields({ checkInAt: at("10:00"), checkOutAt: at("19:00"), shift: DEFAULT_SHIFT, offDay: "holiday" });
    assert.equal(offDay.isLate, false);
    assert.deepEqual(offDay.flags, ["worked_on_off_day"]);
    assert.equal(offDay.offDayReason, "holiday");
  });

  test("short day is Absent by the shift's thresholds", () => {
    const fields = regularisedFields({ checkInAt: at("09:30"), checkOutAt: at("12:00"), shift: DEFAULT_SHIFT });
    assert.equal(fields.status, "Absent");
  });
});

describe("assertCanReviewRegularisation", () => {
  const forbidden = (input) =>
    assert.throws(() => assertCanReviewRegularisation(input), (error) => error.statusCode === 403);

  test("nobody reviews their own request, org-wide reviewers included", () => {
    forbidden({ requestEmployeeId: "a", reviewerEmployeeId: "a", orgWide: true });
  });

  test("an HR user's request goes to their manager (directly or further up), not to other HR", () => {
    const hrWithManager = { requestEmployeeId: "h", requesterIsHr: true, requesterHasManager: true };
    // their manager, a plain manager without org-wide scope
    assert.doesNotThrow(() => assertCanReviewRegularisation({ ...hrWithManager, reviewerEmployeeId: "m", subordinateIds: ["h"] }));
    // their manager's manager
    assert.doesNotThrow(() => assertCanReviewRegularisation({ ...hrWithManager, reviewerEmployeeId: "d", subordinateIds: ["m", "h"] }));
    // an HR colleague (org-wide) who isn't in their chain
    forbidden({ ...hrWithManager, reviewerEmployeeId: "h2", orgWide: true, subordinateIds: [] });
    // an HR colleague who is also their manager
    assert.doesNotThrow(() => assertCanReviewRegularisation({ ...hrWithManager, reviewerEmployeeId: "h2", orgWide: true, subordinateIds: ["h"] }));
    // a manager elsewhere
    forbidden({ ...hrWithManager, reviewerEmployeeId: "x", subordinateIds: ["e"] });
  });

  test("an HR user with no manager: another HR user reviews; nobody reviews their own", () => {
    const hrAlone = { requestEmployeeId: "h", requesterIsHr: true, requesterHasManager: false };
    assert.doesNotThrow(() => assertCanReviewRegularisation({ ...hrAlone, reviewerEmployeeId: "h2", orgWide: true }));
    forbidden({ ...hrAlone, reviewerEmployeeId: "h", orgWide: true, subordinateIds: ["h"] });
    forbidden({ ...hrAlone, reviewerEmployeeId: "m", subordinateIds: ["e"] });
  });

  test("org-wide reviewers see anyone; others only their reports", () => {
    assert.doesNotThrow(() => assertCanReviewRegularisation({ requestEmployeeId: "a", orgWide: true }));
    assert.doesNotThrow(() => assertCanReviewRegularisation({ requestEmployeeId: "a", reviewerEmployeeId: "m", subordinateIds: ["a"] }));
    forbidden({ requestEmployeeId: "b", reviewerEmployeeId: "m", subordinateIds: ["a"] });
  });
});

describe("Full-day requests", () => {
  const forbidden = (input) => assert.throws(() => assertCanReviewFullDay(input), (error) => error.statusCode === 403);

  test("only HR approves an employee's, never their own", () => {
    assert.doesNotThrow(() => assertCanReviewFullDay({ isHr: true, requestEmployeeId: "e", reviewerEmployeeId: "h" }));
    forbidden({ isHr: false, requestEmployeeId: "e", reviewerEmployeeId: "m", subordinateIds: ["e"] });
    forbidden({ isHr: true, requestEmployeeId: "h", reviewerEmployeeId: "h" });
  });

  test("an HR user's goes to their manager; other HR only when they have none", () => {
    const hr = { requestEmployeeId: "h", requesterIsHr: true };
    assert.doesNotThrow(() => assertCanReviewFullDay({ ...hr, requesterHasManager: true, isHr: false, reviewerEmployeeId: "m", subordinateIds: ["h"] }));
    forbidden({ ...hr, requesterHasManager: true, isHr: true, reviewerEmployeeId: "h2", subordinateIds: [] });
    assert.doesNotThrow(() => assertCanReviewFullDay({ ...hr, requesterHasManager: false, isHr: true, reviewerEmployeeId: "h2" }));
    forbidden({ ...hr, requesterHasManager: false, isHr: false, reviewerEmployeeId: "m", subordinateIds: ["h"] });
  });
});

describe("canReviewRequest (what the review list shows)", () => {
  const hrRequest = (type) => ({ type, employee: { _id: "h" } });
  const context = { requesterIsHr: true, requesterHasManager: true };

  test("an HR colleague's request shows to their manager, not to other HR", () => {
    for (const type of ["times", "full_day"]) {
      assert.equal(canReviewRequest(hrRequest(type), { ...context, isHr: false, reviewerEmployeeId: "m", subordinateIds: ["h"] }), true, type);
      assert.equal(canReviewRequest(hrRequest(type), { ...context, isHr: true, orgWide: true, reviewerEmployeeId: "h2" }), false, type);
    }
  });

  test("an employee's Full-day request isn't shown to their manager", () => {
    assert.equal(canReviewRequest({ type: "full_day", employee: "e" }, { isHr: false, reviewerEmployeeId: "m", subordinateIds: ["e"] }), false);
    assert.equal(canReviewRequest({ type: "times", employee: "e" }, { isHr: false, reviewerEmployeeId: "m", subordinateIds: ["e"] }), true);
  });
});

describe("regularisedFields: early departure", () => {
  const at = (time, date = "2026-12-09") => istInstant(date, time);

  test("a check-out before the shift's end is flagged with the minutes", () => {
    const fields = regularisedFields({ checkInAt: at("09:30"), checkOutAt: at("17:00"), shift: DEFAULT_SHIFT });
    assert.equal(fields.earlyDepartureMinutes, 90);
    assert.deepEqual(fields.flags, ["left_early"]);
  });

  test("corrected to a full day, the flag goes", () => {
    const record = { flags: ["left_early", "missed_punch"], earlyDepartureMinutes: 90 };
    const fields = regularisedFields({ record, checkInAt: at("09:30"), checkOutAt: at("18:45"), shift: DEFAULT_SHIFT });
    assert.equal(fields.earlyDepartureMinutes, 0);
    assert.deepEqual(fields.flags, []);
  });

  test("second-half leave and off days aren't early", () => {
    const leave = { dayType: "HalfDay", halfDaySession: "SecondHalf" };
    assert.deepEqual(regularisedFields({ checkInAt: at("09:30"), checkOutAt: at("14:00"), shift: DEFAULT_SHIFT, leave }).flags, []);
    const offDay = regularisedFields({ checkInAt: at("09:30"), checkOutAt: at("14:00"), shift: DEFAULT_SHIFT, offDay: "weekly_off" });
    assert.deepEqual(offDay.flags, ["worked_on_off_day"]);
  });

  test("a night shift is judged by its date, not the check-out's", () => {
    const night = { ...DEFAULT_SHIFT, startTime: "22:00", endTime: "06:00", isNightShift: true };
    const fields = regularisedFields({
      checkInAt: at("22:00"),
      checkOutAt: at("05:30", "2026-12-10"),
      shift: night,
      date: "2026-12-09",
    });
    assert.equal(fields.earlyDepartureMinutes, 30);
  });
});

describe("validateRegularisationInput: HR manual entry", () => {
  const hr = (body, options = {}) =>
    validateRegularisationInput(body, { today: TODAY, byHr: true, windowDays: MANUAL_ENTRY_WINDOW_DAYS, ...options });
  const hrFields = (body, options = {}) => {
    try {
      hr(body, options);
    } catch (error) {
      assert.equal(error.statusCode, 400);
      return error.fields;
    }
    assert.fail("expected a validation error");
  };

  test("today is allowed once the check-out time has passed", () => {
    const now = istInstant(TODAY, "19:00");
    assert.equal(hr({ ...ok, date: TODAY }, { now }).date, TODAY);
    assert.ok(hrFields({ ...ok, date: TODAY }, { now: istInstant(TODAY, "18:00") }).checkOut);
  });

  test("never a future day", () => {
    assert.ok(hrFields({ ...ok, date: "2026-12-11" }).date);
  });

  test("up to 90 days back, not before joining", () => {
    assert.equal(MANUAL_ENTRY_WINDOW_DAYS, 90);
    assert.doesNotThrow(() => hr({ ...ok, date: "2026-09-11" }));
    assert.match(hrFields({ ...ok, date: "2026-09-10" }).date, /90 days ago can't be entered/);
    assert.match(hrFields(ok, { joiningDate: "2026-12-10" }).date, /employee's joining date/);
  });

  test("the employee's own rules stay as they were", () => {
    assert.ok(fieldsOf({ ...ok, date: TODAY }).date);
  });
});
