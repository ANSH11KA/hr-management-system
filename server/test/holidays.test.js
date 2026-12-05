// Holidays scoped by company and state; input validation. No database access.
import { describe, test } from "node:test";
import assert from "node:assert/strict";

import { holidayApplies, makeCalendar } from "../src/modules/attendance/services/workCalendar.js";
import { validateHolidayInput } from "../src/modules/attendance/services/holidayService.js";
import Holiday from "../src/modules/attendance/models/Holiday.js";

const ACME = "64b0000000000000000000c1";
const OTHER = "64b0000000000000000000c2";

describe("which holidays apply", () => {
  test("company-wide holidays apply to every employee of that company only", () => {
    const holiday = { company: ACME, states: [] };
    assert.equal(holidayApplies(holiday, { companyId: ACME, state: "Maharashtra" }), true);
    assert.equal(holidayApplies(holiday, { companyId: ACME, state: "" }), true);
    assert.equal(holidayApplies(holiday, { companyId: OTHER, state: "Maharashtra" }), false);
    assert.equal(holidayApplies(holiday, { companyId: null }), false);
  });

  test("state holidays apply only where the employee's location state matches (ignoring case)", () => {
    const holiday = { company: ACME, states: ["Maharashtra", "Goa"] };
    assert.equal(holidayApplies(holiday, { companyId: ACME, state: "maharashtra " }), true);
    assert.equal(holidayApplies(holiday, { companyId: ACME, state: "Karnataka" }), false);
    assert.equal(holidayApplies(holiday, { companyId: ACME, state: "" }), false, "no location state: company-wide only");
  });

  test("a populated company works too", () => {
    assert.equal(holidayApplies({ company: { _id: ACME, name: "Acme" }, states: [] }, { companyId: ACME }), true);
  });

  test("holidays from before scoping (no company) still apply to everyone", () => {
    assert.equal(holidayApplies({ company: null, states: [] }, { companyId: OTHER }), true);
    assert.equal(holidayApplies({}, {}), true);
  });

  test("the calendar only skips applicable holidays", () => {
    const all = [
      { company: ACME, date: "2026-12-07", states: [] },
      { company: ACME, date: "2026-12-08", states: ["Goa"] },
      { company: OTHER, date: "2026-12-09", states: [] },
    ];
    const calendar = makeCalendar({
      holidays: all.filter((holiday) => holidayApplies(holiday, { companyId: ACME, state: "Maharashtra" })),
    });
    assert.equal(calendar.isWorkingDay("2026-12-07"), false);
    assert.equal(calendar.isWorkingDay("2026-12-08"), true);
    assert.equal(calendar.isWorkingDay("2026-12-09"), true);
  });
});

describe("holiday input", () => {
  const valid = { name: " Diwali ", date: "2026-11-08", company: ACME };
  const fails = (body, field) => {
    assert.throws(
      () => validateHolidayInput(body),
      (error) => error.statusCode === 400 && Boolean(error.fields?.[field]),
      `expected an error on ${field}`
    );
  };

  test("defaults and trimming", () => {
    assert.deepEqual(validateHolidayInput(valid), {
      name: "Diwali",
      date: "2026-11-08",
      type: "Company",
      company: ACME,
      states: [],
      description: "",
      isActive: true,
    });
  });

  test("company, name and a real date are required", () => {
    fails({ ...valid, company: undefined }, "company");
    fails({ ...valid, company: "acme" }, "company");
    fails({ ...valid, name: "  " }, "name");
    fails({ ...valid, date: "2026-02-30" }, "date");
    fails({ ...valid, date: "08/11/2026" }, "date");
  });

  test("states are trimmed and de-duplicated, ignoring case", () => {
    assert.deepEqual(validateHolidayInput({ ...valid, states: [" Goa", "goa", "Maharashtra", ""] }).states, ["Goa", "Maharashtra"]);
    fails({ ...valid, states: "Goa" }, "states");
    fails({ ...valid, states: [42] }, "states");
  });

  test("type and active flag", () => {
    assert.equal(validateHolidayInput({ ...valid, type: "National" }).type, "National");
    fails({ ...valid, type: "Festival" }, "type");
    assert.equal(validateHolidayInput({ ...valid, isActive: false }).isActive, false);
    fails({ ...valid, isActive: "no" }, "isActive");
  });
});

describe("Holiday model", () => {
  test("company is required and the old date-only unique index is gone", () => {
    const error = new Holiday({ name: "X", date: "2026-01-01" }).validateSync();
    assert.ok(error?.errors?.company);
    const indexes = Holiday.schema.indexes().map(([fields, options]) => ({ fields, name: options?.name }));
    assert.ok(indexes.some((index) => index.name === "unique_company_holiday"));
    assert.ok(!indexes.some((index) => index.name === "unique_holiday_date"));
  });
});
