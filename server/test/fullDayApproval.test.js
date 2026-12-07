// Full-day approval (docs/LEAVE_POLICY.md): a Half day raised to Full day
// through a "full_day" regularisation request that only HR approves. No
// database access.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import AttendanceRegularisation from "../src/modules/attendance/models/AttendanceRegularisation.js";
import {
  REGULARISATION_TYPES,
  assertCanReviewFullDay,
  fullDayFields,
  istInstant,
  regularisedFields,
  validateFullDayRequest,
} from "../src/modules/attendance/services/regularisationRules.js";
import { DEFAULT_SHIFT } from "../src/modules/attendance/services/shiftRules.js";
import { compOffWorth } from "../src/modules/leave/services/leaveRules.js";
import { mergeWithDefaults } from "../src/modules/leave/services/leaveTypeRules.js";

const TODAY = "2026-12-10";
const halfDay = { date: "2026-12-09", status: "Half Day", flags: [], workingMinutes: 300 };
const ok = { type: "full_day", date: "2026-12-09", reason: "Client visit in the afternoon" };

const fieldsOf = (body, options = {}) => {
  try {
    validateFullDayRequest(body, { today: TODAY, record: halfDay, ...options });
  } catch (error) {
    assert.equal(error.statusCode, 400);
    return error.fields;
  }
  assert.fail("expected a validation error");
};

describe("full-day request", () => {
  test("a new regularisation type", () => {
    assert.deepEqual([...REGULARISATION_TYPES], ["times", "full_day"]);
  });

  test("a past Half day with a reason", () => {
    assert.deepEqual(validateFullDayRequest(ok, { today: TODAY, record: halfDay }), ok);
  });

  test("only for a Half day", () => {
    assert.ok(fieldsOf(ok, { record: { ...halfDay, status: "Present" } }).date);
    assert.ok(fieldsOf(ok, { record: { ...halfDay, status: "Absent" } }).date);
    assert.ok(fieldsOf(ok, { record: null }).date);
  });

  test("a past day inside the window, after joining; a reason is required", () => {
    assert.ok(fieldsOf({ ...ok, date: TODAY }).date);
    assert.ok(fieldsOf({ ...ok, date: "2026-11-09" }).date);
    assert.ok(fieldsOf(ok, { joiningDate: "2026-12-10" }).date);
    assert.ok(fieldsOf({ ...ok, reason: "ok" }).reason);
    assert.ok(fieldsOf({ ...ok, reason: "x".repeat(501) }).reason);
  });

  test("the model needs no times for a full-day request, but does for a times request", () => {
    const base = { employee: new mongoose.Types.ObjectId(), date: "2026-12-09", reason: "Client visit", requestedBy: new mongoose.Types.ObjectId() };
    assert.equal(new AttendanceRegularisation({ ...base, type: "full_day" }).validateSync(), undefined);
    const times = new AttendanceRegularisation(base).validateSync();
    assert.ok(times.errors.checkInAt && times.errors.checkOutAt);
  });
});

describe("only HR approves", () => {
  test("HR approves others' requests", () => {
    assert.doesNotThrow(() => assertCanReviewFullDay({ isHr: true, requestEmployeeId: "E1", reviewerEmployeeId: "E2" }));
    assert.doesNotThrow(() => assertCanReviewFullDay({ isHr: true, requestEmployeeId: "E1" }));
  });

  test("managers can't, and nobody approves their own", () => {
    assert.throws(() => assertCanReviewFullDay({ isHr: false, requestEmployeeId: "E1", reviewerEmployeeId: "M1" }), (error) => error.statusCode === 403);
    assert.throws(() => assertCanReviewFullDay({ isHr: true, requestEmployeeId: "E1", reviewerEmployeeId: "E1" }), (error) => error.statusCode === 403);
  });
});

describe("approval", () => {
  test("Half day -> Full day, flagged; times unchanged", () => {
    assert.deepEqual(fullDayFields({ ...halfDay, flags: ["worked_on_off_day"] }), {
      status: "Present",
      flags: ["worked_on_off_day", "full_day_approved"],
    });
  });

  test("refused when the day is no longer a Half day", () => {
    assert.throws(() => fullDayFields({ ...halfDay, status: "Present" }), (error) => error.statusCode === 409);
    assert.throws(() => fullDayFields(null), (error) => error.statusCode === 409);
  });

  test("a later times correction is judged afresh and drops the approval", () => {
    const record = { ...halfDay, status: "Present", flags: ["full_day_approved"] };
    const fields = regularisedFields({ record, checkInAt: istInstant("2026-12-09", "10:00"), checkOutAt: istInstant("2026-12-09", "15:00"), shift: DEFAULT_SHIFT });
    assert.equal(fields.status, "Half Day");
    // 15:00 is before the 18:30 end, so it is also an early departure.
    assert.deepEqual(fields.flags, ["left_early"]);
  });

  test("on a weekly off it raises the comp-off from 0.5 to 1", () => {
    const CL = mergeWithDefaults().get("CL");
    const day = { ...halfDay, flags: ["worked_on_off_day"], offDayReason: "weekly_off" };
    assert.equal(compOffWorth(day, CL), 0.5);
    assert.equal(compOffWorth({ ...day, ...fullDayFields(day) }, CL), 1);
  });
});
