// Shift rules: built-in default, which shift applies, lateness, day status
// and input validation. No database access.
import { describe, test } from "node:test";
import assert from "node:assert/strict";

import {
  DEFAULT_SHIFT,
  isLateCheckIn,
  lateAfterMinutes,
  maxBreakOf,
  pickShift,
  publicShift,
  shiftSnapshot,
  statusForMinutes,
  toMinutes,
  validateShiftInput,
} from "../src/modules/attendance/services/shiftRules.js";
import { RULES } from "../src/shared/utils/rules.js";

const COMPANY = "64b000000000000000000001";
const OTHER_COMPANY = "64b000000000000000000002";

const shift = (overrides = {}) => ({
  _id: "64c000000000000000000001",
  company: COMPANY,
  name: "Morning",
  startTime: "07:00",
  endTime: "15:00",
  graceMinutes: 10,
  halfDayMinutes: 200,
  fullDayMinutes: 420,
  maxBreakMinutes: 30,
  isNightShift: false,
  isActive: true,
  ...overrides,
});

describe("built-in default shift", () => {
  test("equals today's RULES, so nothing changes until HR edits a shift", () => {
    assert.equal(lateAfterMinutes(DEFAULT_SHIFT), RULES.LATE_AFTER_MINUTES);
    assert.equal(toMinutes(DEFAULT_SHIFT.startTime), RULES.OFFICE_START_MINUTES);
    assert.equal(toMinutes(DEFAULT_SHIFT.endTime), RULES.OFFICE_END_MINUTES);
    assert.equal(maxBreakOf(DEFAULT_SHIFT), RULES.MAX_LUNCH_MINUTES);
    assert.equal(statusForMinutes(RULES.FULL_DAY_MINUTES), "Present");
    assert.equal(statusForMinutes(RULES.FULL_DAY_MINUTES - 1), "Half Day");
    assert.equal(statusForMinutes(RULES.HALF_DAY_MINUTES), "Half Day");
    assert.equal(statusForMinutes(RULES.HALF_DAY_MINUTES - 1), "Absent");
  });

  test("late only after the grace period", () => {
    assert.equal(isLateCheckIn(RULES.LATE_AFTER_MINUTES), false);
    assert.equal(isLateCheckIn(RULES.LATE_AFTER_MINUTES + 1), true);
  });
});

describe("a custom shift", () => {
  const morning = shift();

  test("lateness uses its start time and grace", () => {
    assert.equal(lateAfterMinutes(morning), 7 * 60 + 10);
    assert.equal(isLateCheckIn(7 * 60 + 10, morning), false);
    assert.equal(isLateCheckIn(7 * 60 + 11, morning), true);
  });

  test("day status uses its own thresholds", () => {
    assert.equal(statusForMinutes(420, morning), "Present");
    assert.equal(statusForMinutes(419, morning), "Half Day");
    assert.equal(statusForMinutes(199, morning), "Absent");
  });

  test("snapshot keeps the rules; public view adds the late-after time", () => {
    const snapshot = shiftSnapshot(morning);
    assert.deepEqual(Object.keys(snapshot).sort(), [
      "endTime", "fullDayMinutes", "graceMinutes", "halfDayMinutes", "isNightShift", "maxBreakMinutes", "name", "startTime",
    ]);
    assert.equal(statusForMinutes(419, snapshot), "Half Day");
    assert.equal(publicShift(morning).lateAfter, "07:10");
    assert.equal(publicShift().lateAfter, "09:45");
    assert.equal(publicShift()._id, null);
  });

  test("missing fields fall back to the default rules", () => {
    const partial = { startTime: "10:00" };
    assert.equal(lateAfterMinutes(partial), 600 + DEFAULT_SHIFT.graceMinutes);
    assert.equal(maxBreakOf(partial), DEFAULT_SHIFT.maxBreakMinutes);
  });
});

describe("pickShift", () => {
  const own = shift({ name: "Own" });
  const atLocation = shift({ _id: "64c000000000000000000002", name: "Location" });
  const companyDefault = shift({ _id: "64c000000000000000000003", name: "Default", isDefault: true });

  test("employee, then location, then company default, then built-in", () => {
    const pick = (input) => pickShift({ companyId: COMPANY, ...input }).name;
    assert.equal(pick({ employeeShift: own, locationShift: atLocation, companyDefault }), "Own");
    assert.equal(pick({ locationShift: atLocation, companyDefault }), "Location");
    assert.equal(pick({ companyDefault }), "Default");
    assert.equal(pick({}), DEFAULT_SHIFT.name);
  });

  test("skips inactive shifts and shifts of another company", () => {
    const picked = pickShift({
      companyId: COMPANY,
      employeeShift: shift({ isActive: false }),
      locationShift: shift({ company: OTHER_COMPANY }),
      companyDefault,
    });
    assert.equal(picked.name, "Default");
  });

  test("an employee without a company still gets their own shift", () => {
    assert.equal(pickShift({ companyId: null, employeeShift: own }).name, "Own");
  });
});

describe("validateShiftInput", () => {
  const valid = { name: " Morning ", code: "am", company: COMPANY, startTime: "07:00", endTime: "15:00" };

  test("accepts a minimal shift and fills the defaults", () => {
    const values = validateShiftInput(valid);
    assert.equal(values.name, "Morning");
    assert.equal(values.code, "AM");
    assert.equal(values.graceMinutes, DEFAULT_SHIFT.graceMinutes);
    assert.equal(values.fullDayMinutes, DEFAULT_SHIFT.fullDayMinutes);
    assert.equal(values.isActive, true);
    assert.equal(values.isDefault, false);
    assert.equal(values.isNightShift, false);
  });

  test("accepts numbers sent as strings by forms", () => {
    assert.equal(validateShiftInput({ ...valid, graceMinutes: "5" }).graceMinutes, 5);
  });

  const fieldsOf = (body) => {
    try {
      validateShiftInput(body);
    } catch (error) {
      assert.equal(error.statusCode, 400);
      return error.fields;
    }
    assert.fail("expected a validation error");
  };

  test("reports each bad field", () => {
    const fields = fieldsOf({ name: "", company: "x", startTime: "7:00", endTime: "25:00", graceMinutes: 1.5 });
    assert.deepEqual(Object.keys(fields).sort(), ["company", "endTime", "graceMinutes", "name", "startTime"]);
  });

  test("end before start needs the night-shift flag", () => {
    assert.ok(fieldsOf({ ...valid, startTime: "22:00", endTime: "06:00" }).endTime);
    assert.equal(validateShiftInput({ ...valid, startTime: "22:00", endTime: "06:00", isNightShift: true }).isNightShift, true);
  });

  test("half day can't exceed full day; default must be active", () => {
    assert.ok(fieldsOf({ ...valid, halfDayMinutes: 500, fullDayMinutes: 480 }).halfDayMinutes);
    assert.ok(fieldsOf({ ...valid, isDefault: true, isActive: false }).isActive);
  });

  test("flags must be booleans", () => {
    assert.ok(fieldsOf({ ...valid, isActive: "yes" }).isActive);
  });
});
