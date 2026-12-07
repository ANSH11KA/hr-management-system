// Holidays scoped by company and state; input validation. No database access.
import { describe, test } from "node:test";
import assert from "node:assert/strict";

import { holidayApplies, makeCalendar } from "../src/modules/attendance/services/workCalendar.js";
import fs from "node:fs";
import {
  MAX_GROUP_COMPANIES,
  groupHolidays,
  holidayClash,
  limitsOverlap,
  planGroupCreate,
  readCompanyIds,
  statesOverlap,
  validateHolidayInput,
} from "../src/modules/attendance/services/holidayService.js";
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
      locations: [],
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
    assert.equal(validateHolidayInput({ ...valid, type: "Festival" }).type, "Festival");
    assert.equal(validateHolidayInput({ ...valid, type: "Optional" }).type, "Optional");
    fails({ ...valid, type: "Bank" }, "type");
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

const THIRD = "64b0000000000000000000c3";

describe("one holiday for several companies", () => {
  test("companyIds: de-duplicated, at least one, valid ids; a single company is the older request", () => {
    assert.deepEqual(readCompanyIds({ companyIds: [ACME, OTHER, ACME, ""] }), { companyIds: [ACME, OTHER], legacy: false, error: "" });
    assert.deepEqual(readCompanyIds({ company: ACME }), { companyIds: [ACME], legacy: true, error: "" });
    assert.match(readCompanyIds({ companyIds: [] }).error, /at least one company/);
    assert.match(readCompanyIds({}).error, /at least one company/);
    assert.match(readCompanyIds({ companyIds: [ACME, "acme"] }).error, /invalid/);
    const many = Array.from({ length: MAX_GROUP_COMPANIES + 1 }, (_, index) => index.toString(16).padStart(24, "0"));
    assert.match(readCompanyIds({ companyIds: many }).error, /at most/);
  });

  test("states overlap: empty means everyone; otherwise any shared state, ignoring case", () => {
    assert.equal(statesOverlap([], ["Goa"]), true);
    assert.equal(statesOverlap(["Goa"], []), true);
    assert.equal(statesOverlap(["Goa", "Kerala"], ["kerala"]), true);
    assert.equal(statesOverlap(["Goa"], ["Kerala"]), false);
  });

  test("a clash is the same name, or an active holiday for the same employees", () => {
    const diwali = { name: "Diwali", states: [], isActive: true };
    assert.match(holidayClash({ name: "diwali ", states: ["Goa"], isActive: false }, diwali), /already has "diwali "/);
    assert.match(holidayClash({ name: "Founders' day", states: [], isActive: true }, diwali), /same employees/);
    // regional holidays for different states on one date are fine
    assert.equal(holidayClash({ name: "Onam", states: ["Kerala"], isActive: true }, { name: "Bonalu", states: ["Telangana"], isActive: true }), "");
    // an inactive one doesn't count as a holiday
    assert.equal(holidayClash({ name: "Old", states: [], isActive: false }, diwali), "");
    assert.equal(holidayClash({ name: "Founders' day", states: [], isActive: true }, { ...diwali, isActive: false }), "");
  });

  test("the plan skips only the companies with a clash", () => {
    const values = { name: "Diwali", states: [], isActive: true };
    const existing = [
      { _id: "h1", company: OTHER, name: "Diwali", states: [], isActive: true },
      { _id: "h2", company: THIRD, name: "Onam", states: ["Kerala"], isActive: true },
    ];
    const plan = planGroupCreate([ACME, OTHER], values, existing);
    assert.deepEqual(plan.create, [ACME]);
    assert.deepEqual(plan.skipped, [{ company: OTHER, reason: 'already has "Diwali" on this date', holiday: "h1" }]);
    // the third company's Kerala-only holiday clashes with an all-locations one
    assert.deepEqual(planGroupCreate([THIRD], values, existing).create, []);
    assert.deepEqual(planGroupCreate([THIRD], { ...values, states: ["Goa"] }, existing).create, [THIRD]);
    assert.deepEqual(planGroupCreate([ACME, OTHER], values, []).create, [ACME, OTHER]);
  });

  test("the list shows a group once, with its companies; ungrouped holidays stay apart", () => {
    const group = "64b00000000000000000g001".replace("g", "a");
    const rows = groupHolidays([
      { _id: "1", groupId: group, name: "Diwali", date: "2026-11-08", company: { _id: OTHER, name: "Zeta" } },
      { _id: "2", groupId: null, name: "Onam", date: "2026-08-26", company: { _id: ACME, name: "Acme" } },
      { _id: "3", groupId: group, name: "Diwali", date: "2026-11-08", company: { _id: ACME, name: "Acme" } },
      { _id: "4", groupId: null, name: "Holi", date: "2026-03-03", company: { _id: ACME, name: "Acme" } },
    ]);
    assert.deepEqual(rows.map((row) => [row._id, row.groupSize]), [["1", 2], ["2", 1], ["4", 1]]);
    assert.deepEqual(rows[0].holidayIds, ["1", "3"]);
    assert.deepEqual(rows[0].companies, [
      { _id: ACME, name: "Acme", holidayId: "3" },
      { _id: OTHER, name: "Zeta", holidayId: "1" },
    ]);
  });

  test("the model keeps the per-company unique index and has a groupId", () => {
    assert.ok(Holiday.schema.path("groupId"));
    assert.equal(new Holiday({ name: "X", date: "2026-01-01", company: ACME }).groupId, null);
  });

  test("the service: one transaction, only active companies, edit/delete scopes", () => {
    const source = fs.readFileSync(new URL("../src/modules/attendance/services/holidayService.js", import.meta.url), "utf8");
    assert.match(source, /session\.withTransaction/);
    assert.match(source, /isActive === false\)/);
    assert.match(source, /\["one", "group"\]/);
    assert.match(source, /deleteMany\(\{ groupId: holiday\.groupId \}\)/);
  });
});

const LOC_PUNE = "64b0000000000000000000d1";
const LOC_GOA = "64b0000000000000000000d2";

describe("holidays limited to locations", () => {
  test("applies at a listed location, or in a listed state", () => {
    const holiday = { company: ACME, states: ["Goa"], locations: [LOC_PUNE] };
    assert.equal(holidayApplies(holiday, { companyId: ACME, state: "Maharashtra", locationId: LOC_PUNE }), true);
    assert.equal(holidayApplies(holiday, { companyId: ACME, state: "Goa", locationId: LOC_GOA }), true);
    assert.equal(holidayApplies(holiday, { companyId: ACME, state: "Maharashtra", locationId: LOC_GOA }), false);
    assert.equal(holidayApplies(holiday, { companyId: ACME }), false, "no location: company-wide only");
  });

  test("locations only", () => {
    const holiday = { company: ACME, states: [], locations: [{ _id: LOC_PUNE }] };
    assert.equal(holidayApplies(holiday, { companyId: ACME, locationId: LOC_PUNE }), true);
    assert.equal(holidayApplies(holiday, { companyId: ACME, locationId: LOC_GOA, state: "Goa" }), false);
    assert.equal(holidayApplies(holiday, { companyId: OTHER, locationId: LOC_PUNE }), false);
  });

  test("input: valid ids, de-duplicated", () => {
    const valid = { name: "Local fair", date: "2026-11-08", company: ACME };
    assert.deepEqual(validateHolidayInput({ ...valid, locations: [LOC_PUNE, LOC_PUNE, LOC_GOA] }).locations, [LOC_PUNE, LOC_GOA]);
    assert.throws(() => validateHolidayInput({ ...valid, locations: ["pune"] }), (error) => Boolean(error.fields?.locations));
    assert.throws(() => validateHolidayInput({ ...valid, locations: LOC_PUNE }), (error) => Boolean(error.fields?.locations));
  });

  test("limits overlap: none means everyone; same kind compares; a mix is taken to overlap", () => {
    assert.equal(limitsOverlap({}, { locations: [LOC_PUNE] }), true);
    assert.equal(limitsOverlap({ locations: [LOC_PUNE] }, { locations: [LOC_GOA] }), false);
    assert.equal(limitsOverlap({ locations: [LOC_PUNE] }, { locations: [LOC_PUNE] }), true);
    assert.equal(limitsOverlap({ states: ["Goa"] }, { states: ["Kerala"] }), false);
    assert.equal(limitsOverlap({ states: ["Goa"] }, { locations: [LOC_PUNE] }), true);
  });
});

describe("optional holidays", () => {
  const optional = { _id: "64b0000000000000000000e1", company: ACME, type: "Optional", states: [], locations: [] };

  test("count only when chosen", () => {
    assert.equal(holidayApplies(optional, { companyId: ACME }), false);
    assert.equal(holidayApplies(optional, { companyId: ACME, chosen: new Set() }), false);
    assert.equal(holidayApplies(optional, { companyId: ACME, chosen: new Set([optional._id]) }), true);
  });

  test("listed to choose from with includeOptional, still by company and limits", () => {
    assert.equal(holidayApplies(optional, { companyId: ACME, includeOptional: true }), true);
    assert.equal(holidayApplies(optional, { companyId: OTHER, includeOptional: true }), false);
    const goaOnly = { ...optional, states: ["Goa"] };
    assert.equal(holidayApplies(goaOnly, { companyId: ACME, state: "Kerala", includeOptional: true }), false);
  });

  test("an optional holiday doesn't clash with a regular one on the same date", () => {
    const regular = { name: "Diwali", type: "Festival", states: [], locations: [], isActive: true };
    assert.equal(holidayClash(regular, { name: "Bhai Dooj", type: "Optional", states: [], locations: [], isActive: true }), "");
    assert.match(holidayClash(regular, { name: "Bhai Dooj", type: "Company", states: [], locations: [], isActive: true }), /same employees/);
    assert.match(holidayClash({ ...regular, type: "Optional" }, { name: "Diwali", type: "Optional", isActive: true }), /already has/);
  });
});
