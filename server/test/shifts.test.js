// Shift rules: built-in default, which shift applies, lateness, day status
// and input validation. No database access.
import { describe, test } from "node:test";
import assert from "node:assert/strict";

import {
  DEFAULT_SHIFT,
  NIGHT_CHECKOUT_WINDOW_MINUTES,
  earlyDepartureMinutes,
  shiftEndAt,
  currentRecord,
  shiftDayOf,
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

describe("night shifts", () => {
  const night = shift({ name: "Night", startTime: "22:00", endTime: "06:00", graceMinutes: 15, isNightShift: true });
  const at = (date, time) => new Date(`${date}T${time}:00+05:30`);
  const record = (date, extra = {}) => ({
    date,
    checkInAt: at(date, "22:00"),
    checkOutAt: null,
    shiftSnapshot: shiftSnapshot(night),
    ...extra,
  });

  test("a check-in in the evening is that day's shift", () => {
    assert.deepEqual(shiftDayOf(at("2026-12-07", "21:55"), night), { date: "2026-12-07", minutes: 21 * 60 + 55 });
    assert.equal(isLateCheckIn(shiftDayOf(at("2026-12-07", "22:10"), night).minutes, night), false);
    assert.equal(isLateCheckIn(shiftDayOf(at("2026-12-07", "22:20"), night).minutes, night), true);
  });

  test("a check-in after midnight belongs to last night's shift and is late", () => {
    const day = shiftDayOf(at("2026-12-08", "00:30"), night);
    assert.deepEqual(day, { date: "2026-12-07", minutes: 1440 + 30 });
    assert.equal(isLateCheckIn(day.minutes, night), true);
  });

  test("grace running past midnight still counts", () => {
    const lateNight = shift({ startTime: "23:50", endTime: "07:00", graceMinutes: 15, isNightShift: true });
    assert.equal(isLateCheckIn(shiftDayOf(at("2026-12-08", "00:03"), lateNight).minutes, lateNight), false);
    assert.equal(isLateCheckIn(shiftDayOf(at("2026-12-08", "00:06"), lateNight).minutes, lateNight), true);
  });

  test("a check-in after the shift's end time is a new day", () => {
    assert.equal(shiftDayOf(at("2026-12-08", "06:30"), night).date, "2026-12-08");
  });

  test("day shifts never move to yesterday", () => {
    assert.deepEqual(shiftDayOf(at("2026-12-08", "00:30"), DEFAULT_SHIFT), { date: "2026-12-08", minutes: 30 });
  });

  test("the next morning, check-out finds last night's open record", () => {
    const open = record("2026-12-07");
    assert.equal(currentRecord([open], at("2026-12-08", "06:05")), open);
    // Up to the window after the shift's end.
    const lastMinute = 6 * 60 + NIGHT_CHECKOUT_WINDOW_MINUTES;
    const hh = String(Math.floor(lastMinute / 60)).padStart(2, "0");
    const mm = String(lastMinute % 60).padStart(2, "0");
    assert.equal(currentRecord([open], at("2026-12-08", `${hh}:${mm}`)), open);
  });

  test("after the window, last night's record is left for the missed-punch job", () => {
    assert.equal(currentRecord([record("2026-12-07")], at("2026-12-08", "13:00")), null);
  });

  test("a finished night shift stays current until the window ends", () => {
    const done = record("2026-12-07", { checkOutAt: at("2026-12-08", "06:00") });
    assert.equal(currentRecord([done], at("2026-12-08", "07:00")), done);
  });

  test("today's record wins; a day-shift record from yesterday is never current", () => {
    const today = record("2026-12-08", { checkInAt: at("2026-12-08", "01:00") });
    assert.equal(currentRecord([record("2026-12-07"), today], at("2026-12-08", "02:00")), today);
    const day = { date: "2026-12-07", checkInAt: at("2026-12-07", "09:30"), checkOutAt: null, shiftSnapshot: shiftSnapshot(DEFAULT_SHIFT) };
    assert.equal(currentRecord([day], at("2026-12-08", "01:00")), null);
    // Records from before shifts existed have no snapshot.
    assert.equal(currentRecord([{ date: "2026-12-07", checkInAt: at("2026-12-07", "09:30") }], at("2026-12-08", "01:00")), null);
    assert.equal(currentRecord([], at("2026-12-08", "01:00")), null);
  });
});

describe("early departure", () => {
  const at = (date, time) => new Date(`${date}T${time}:00+05:30`);
  const date = "2026-12-07";

  test("a day shift ends on its own date; a night shift the next morning", () => {
    assert.equal(shiftEndAt(date, DEFAULT_SHIFT).toISOString(), at(date, "18:30").toISOString());
    const night = shift({ startTime: "22:00", endTime: "06:00", isNightShift: true });
    assert.equal(shiftEndAt(date, night).toISOString(), at("2026-12-08", "06:00").toISOString());
  });

  test("minutes before the shift's end; none at or after it", () => {
    assert.equal(earlyDepartureMinutes({ date, checkOutAt: at(date, "17:30"), shift: DEFAULT_SHIFT }), 60);
    assert.equal(earlyDepartureMinutes({ date, checkOutAt: at(date, "18:30"), shift: DEFAULT_SHIFT }), 0);
    assert.equal(earlyDepartureMinutes({ date, checkOutAt: at(date, "20:00"), shift: DEFAULT_SHIFT }), 0);
    // Seconds don't make a minute.
    assert.equal(earlyDepartureMinutes({ date, checkOutAt: new Date(at(date, "18:30") - 30000), shift: DEFAULT_SHIFT }), 0);
  });

  test("by the shift: night shift checked out at 05:00 is an hour early", () => {
    const night = shift({ startTime: "22:00", endTime: "06:00", isNightShift: true });
    assert.equal(earlyDepartureMinutes({ date, checkOutAt: at("2026-12-08", "05:00"), shift: night }), 60);
    assert.equal(earlyDepartureMinutes({ date, checkOutAt: at("2026-12-08", "06:10"), shift: night }), 0);
  });

  test("not on an off day, full-day leave or second-half leave", () => {
    const base = { date, checkOutAt: at(date, "13:00"), shift: DEFAULT_SHIFT };
    assert.equal(earlyDepartureMinutes({ ...base, offDay: "holiday" }), 0);
    assert.equal(earlyDepartureMinutes({ ...base, leave: { dayType: "FullDay" } }), 0);
    assert.equal(earlyDepartureMinutes({ ...base, leave: { dayType: "HalfDay", halfDaySession: "SecondHalf" } }), 0);
    // First-half leave: the afternoon is work, so leaving at 13:00 is early.
    assert.equal(earlyDepartureMinutes({ ...base, leave: { dayType: "HalfDay", halfDaySession: "FirstHalf" } }), 330);
  });

  test("no check-out, nothing to judge", () => {
    assert.equal(earlyDepartureMinutes({ date, checkOutAt: null, shift: DEFAULT_SHIFT }), 0);
  });
});
