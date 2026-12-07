// Optional holidays: who may choose and withdraw, and the quota. No
// database access.
import { describe, test } from "node:test";
import assert from "node:assert/strict";

import {
  DEFAULT_OPTIONAL_HOLIDAYS_PER_YEAR,
  assertCanChoose,
  assertCanWithdraw,
  quotaOf,
} from "../src/modules/attendance/services/optionalHolidayRules.js";
import { normaliseSettings } from "../src/modules/organization/services/companySectionsService.js";

const TODAY = "2026-12-07";
const holiday = { _id: "h1", type: "Optional", date: "2026-12-24", isActive: true };
const base = { holiday, today: TODAY, quota: 2, used: 0, applies: true };
const status = (input) => {
  try {
    assertCanChoose({ ...base, ...input });
    return 0;
  } catch (error) {
    return error.statusCode;
  }
};

describe("choosing", () => {
  test("an offered optional holiday, today or later, within the quota", () => {
    assert.equal(status({}), 0);
    assert.equal(status({ holiday: { ...holiday, date: TODAY } }), 0);
    assert.equal(status({ used: 1 }), 0);
  });

  test("refused: missing or inactive, not optional, not offered, past", () => {
    assert.equal(status({ holiday: null }), 404);
    assert.equal(status({ holiday: { ...holiday, isActive: false } }), 404);
    assert.equal(status({ holiday: { ...holiday, type: "Festival" } }), 400);
    assert.equal(status({ applies: false }), 403);
    assert.equal(status({ holiday: { ...holiday, date: "2026-12-06" } }), 400);
  });

  test("refused: already chosen, quota used or none, leave or a check-in that day", () => {
    assert.equal(status({ alreadyChosen: true }), 409);
    assert.equal(status({ used: 2 }), 409);
    assert.throws(() => assertCanChoose({ ...base, used: 2 }), /already chosen 2 optional holidays for 2026/);
    assert.throws(() => assertCanChoose({ ...base, quota: 0 }), /doesn't offer optional holidays/);
    assert.equal(status({ hasLeave: true }), 409);
    assert.equal(status({ checkedIn: true }), 409);
  });
});

describe("withdrawing", () => {
  test("only a current choice, before its day", () => {
    assert.doesNotThrow(() => assertCanWithdraw({ choice: { date: "2026-12-08" }, today: TODAY }));
    assert.throws(() => assertCanWithdraw({ choice: { date: TODAY }, today: TODAY }), (error) => error.statusCode === 409);
    assert.throws(() => assertCanWithdraw({ choice: null, today: TODAY }), (error) => error.statusCode === 404);
  });
});

describe("quota", () => {
  test("the company's setting, else the default of 2", () => {
    assert.equal(DEFAULT_OPTIONAL_HOLIDAYS_PER_YEAR, 2);
    assert.equal(quotaOf({ optionalHolidaysPerYear: 3 }), 3);
    assert.equal(quotaOf({ optionalHolidaysPerYear: 0 }), 0);
    assert.equal(quotaOf({}), 2);
    assert.equal(quotaOf(null), 2);
  });

  test("company settings take it only when sent, 0 to 30", () => {
    const settings = { workingDays: [1, 2, 3, 4, 5] };
    assert.equal("optionalHolidaysPerYear" in normaliseSettings(settings).values, false);
    assert.equal(normaliseSettings({ ...settings, optionalHolidaysPerYear: "3" }).values.optionalHolidaysPerYear, 3);
    assert.ok(normaliseSettings({ ...settings, optionalHolidaysPerYear: 31 }).errors.optionalHolidaysPerYear);
    assert.ok(normaliseSettings({ ...settings, optionalHolidaysPerYear: 1.5 }).errors.optionalHolidaysPerYear);
    assert.ok(normaliseSettings({ ...settings, optionalHolidaysPerYear: "" }).errors.optionalHolidaysPerYear);
  });
});
