// Celebrations (birthdays, work anniversaries) and award rules.
import { describe, test, mock, afterEach } from "node:test";
import assert from "node:assert/strict";

import { addDays, celebrationsBetween, isLeapYear, istParts, occurrenceIn } from "../src/modules/celebrations/services/celebrationRules.js";
import { parseAward, periodOf, isCurrent, REASON_MAX } from "../src/modules/celebrations/services/awardRules.js";
import { listCelebrations, parseRange, sendWish } from "../src/modules/celebrations/services/celebrationService.js";
import Employee from "../src/modules/employees/models/Employee.js";
import { normalizePersonal, normalizePersonalPatch } from "../src/modules/employees/utils/employeeUtils.js";

const person = (id, extra = {}) => ({ _id: id, name: `Person ${id}`, designation: "Engineer", department: "Engineering", dateOfBirth: null, joiningDate: null, hideBirthday: false, ...extra });

describe("celebration rules", () => {
  test("leap years and 29 February", () => {
    assert.equal(isLeapYear(2024), true);
    assert.equal(isLeapYear(2026), false);
    assert.equal(isLeapYear(2000), true);
    assert.equal(isLeapYear(2100), false);
    assert.equal(occurrenceIn(2027, 2, 29), "2027-02-28");
    assert.equal(occurrenceIn(2028, 2, 29), "2028-02-29");
  });

  test("stored dates are read as the IST calendar day", () => {
    assert.deepEqual(istParts(new Date("1990-07-15T00:00:00Z")), { year: 1990, month: 7, day: 15 });
    // IST midnight is 18:30 UTC the day before.
    assert.deepEqual(istParts(new Date("1990-07-14T18:30:00Z")), { year: 1990, month: 7, day: 15 });
    assert.equal(istParts(null), null);
  });

  test("today and the next 7 days, across the year end, in date order", () => {
    const employees = [
      person("a", { dateOfBirth: new Date("1991-01-02T00:00:00Z") }),
      person("b", { joiningDate: new Date("2020-12-30T00:00:00Z") }),
      person("c", { dateOfBirth: new Date("1985-12-28T00:00:00Z") }),
      person("d", { dateOfBirth: new Date("1985-01-10T00:00:00Z") }),
    ];
    const items = celebrationsBetween({ employees, from: "2026-12-28", to: addDays("2026-12-28", 7) });
    assert.deepEqual(items.map((i) => [i.kind, i.date, i.employee._id]), [
      ["birthday", "2026-12-28", "c"],
      ["anniversary", "2026-12-30", "b"],
      ["birthday", "2027-01-02", "a"],
    ]);
    assert.equal(items[1].years, 6);
  });

  test("a birthday never carries the birth year, the full date or the age", () => {
    const [item] = celebrationsBetween({ employees: [person("a", { dateOfBirth: new Date("1979-03-05T00:00:00Z") })], from: "2027-03-01", to: "2027-03-08" });
    assert.equal(item.date, "2027-03-05");
    const json = JSON.stringify(item);
    assert.ok(!json.includes("1979"));
    assert.ok(!/dateOfBirth|age|years/.test(json));
  });

  test("hidden birthdays: left out for everyone, shown to the person themselves (marked)", () => {
    const employees = [person("a", { dateOfBirth: new Date("1990-05-01T00:00:00Z"), hideBirthday: true })];
    assert.deepEqual(celebrationsBetween({ employees, from: "2027-05-01", to: "2027-05-01" }), []);
    const [own] = celebrationsBetween({ employees, from: "2027-05-01", to: "2027-05-01", selfId: "a" });
    assert.equal(own.self, true);
    assert.equal(own.hidden, true);
  });

  test("29 February birthdays and joining dates show on 28 February in other years", () => {
    const employees = [person("a", { dateOfBirth: new Date("1996-02-29T00:00:00Z"), joiningDate: new Date("2024-02-29T00:00:00Z") })];
    const items = celebrationsBetween({ employees, from: "2027-02-25", to: "2027-03-03" });
    assert.deepEqual(items.map((i) => [i.kind, i.date]), [["birthday", "2027-02-28"], ["anniversary", "2027-02-28"]]);
    assert.equal(items[1].years, 3);
  });

  test("work anniversaries start at one full year; a joining day this year isn't one", () => {
    const employees = [person("a", { joiningDate: new Date("2026-12-14T00:00:00Z") }), person("b", { joiningDate: new Date("2025-12-14T00:00:00Z") })];
    const items = celebrationsBetween({ employees, from: "2026-12-12", to: "2026-12-19" });
    assert.deepEqual(items.map((i) => [i.employee._id, i.years]), [["b", 1]]);
  });

  test("the range: default today + 7 days, at most 62 days, To after From", () => {
    assert.deepEqual(parseRange({}, "2026-12-12"), { from: "2026-12-12", to: "2026-12-19" });
    assert.deepEqual(parseRange({ from: "2026-12-01", to: "2026-12-31" }, "2026-12-12"), { from: "2026-12-01", to: "2026-12-31" });
    assert.throws(() => parseRange({ from: "2026-12-10", to: "2026-12-01" }), /on or after/);
    assert.throws(() => parseRange({ from: "2026-01-01", to: "2026-06-01" }), /at most 62/);
    assert.throws(() => parseRange({ from: "2026-02-30" }), /From/);
  });
});

describe("celebrations service", () => {
  afterEach(() => mock.restoreAll());

  test("the response has names, days and years of service only", async () => {
    const rows = [
      { _id: "e1", personal: { firstName: "Asha", lastName: "Rao", dateOfBirth: new Date("1988-12-14T00:00:00Z") }, joiningDate: new Date("2019-12-13T00:00:00Z"), designation: "Lead", department: "Ops", profilePicture: { filename: "secret-file-123.jpg" }, company: { name: "Acme Pvt Ltd" } },
      { _id: "e2", personal: { firstName: "Hidden", lastName: "One", dateOfBirth: new Date("1990-12-13T00:00:00Z"), hideBirthday: true }, joiningDate: new Date("2026-01-01T00:00:00Z"), department: "Ops" },
    ];
    const chain = { select: () => chain, populate: () => chain, lean: async () => rows };
    mock.method(Employee, "find", () => chain);
    const out = await listCelebrations({ query: {}, employee: null, today: "2026-12-12" });
    const json = JSON.stringify(out);
    assert.deepEqual(out.items.map((i) => [i.kind, i.date, i.employee.name, i.years ?? null]), [
      ["anniversary", "2026-12-13", "Asha Rao", 7],
      ["birthday", "2026-12-14", "Asha Rao", null],
    ]);
    assert.ok(!json.includes("1988") && !json.includes("1990") && !json.includes("Hidden"));
    // A photo flag and the company name; never the photo's file name.
    assert.equal(out.items[0].employee.hasPhoto, true);
    assert.equal(out.items[0].company, "Acme Pvt Ltd");
    assert.ok(!json.includes("secret-file") && !json.includes("filename") && !json.includes("dateOfBirth"));
    assert.equal(out.me, null);
  });
});

describe("wishes: input checks before anything is read", () => {
  const user = { _id: "64b000000000000000000009", name: "Sender" };
  test("a bad person, a bad kind, or yourself: 400", async () => {
    await assert.rejects(sendWish({ body: { employeeId: "nope", kind: "birthday" }, user }), (e) => (e.statusCode ?? e.status) === 400);
    await assert.rejects(sendWish({ body: { employeeId: "64b000000000000000000001", kind: "party" }, user }), (e) => (e.statusCode ?? e.status) === 400);
    await assert.rejects(sendWish({ body: { employeeId: "64b000000000000000000001" }, user }), (e) => (e.statusCode ?? e.status) === 400);
    await assert.rejects(
      sendWish({ body: { employeeId: "64b000000000000000000001", kind: "birthday" }, user, employee: { _id: "64b000000000000000000001" } }),
      /yourself/
    );
  });
});

describe("employee edits never set hideBirthday", () => {
  test("create and patch drop it", () => {
    assert.equal("hideBirthday" in normalizePersonal({ firstName: "A", hideBirthday: true }), false);
    assert.equal("hideBirthday" in normalizePersonalPatch({ firstName: "A", hideBirthday: true }), false);
  });
});

describe("award rules", () => {
  test("periods: ISO week (Monday to Sunday), month, year", () => {
    assert.deepEqual(periodOf("week", "2026-12-12"), { periodKey: "2026-W50", periodStart: "2026-12-07", periodEnd: "2026-12-13", periodLabel: "Week 50, 7 Dec – 13 Dec 2026" });
    // 1 January 2027 is a Friday: still week 53 of 2026.
    assert.equal(periodOf("week", "2027-01-01").periodKey, "2026-W53");
    assert.equal(periodOf("week", "2027-01-01").periodStart, "2026-12-28");
    assert.deepEqual(periodOf("month", "2028-02-10"), { periodKey: "2028-02", periodStart: "2028-02-01", periodEnd: "2028-02-29", periodLabel: "February 2028" });
    assert.deepEqual(periodOf("year", "2026-06-01"), { periodKey: "2026", periodStart: "2026-01-01", periodEnd: "2026-12-31", periodLabel: "2026" });
  });

  const id = "64b000000000000000000001";
  const today = "2026-12-12";

  test("input checks on a new award", () => {
    assert.deepEqual(parseAward({ employee: id, type: "month", date: "2026-12-01", reason: "  Closed the audit early  " }, { today }), { employee: id, type: "month", date: "2026-12-01", reason: "Closed the audit early" });
    assert.throws(() => parseAward({ type: "month", date: "2026-12-01", reason: "Great work" }, { today }), /Employee is required/);
    assert.throws(() => parseAward({ employee: "nope", type: "month", date: "2026-12-01", reason: "Great work" }, { today }), /Employee isn't valid/);
    assert.throws(() => parseAward({ employee: id, type: "day", date: "2026-12-01", reason: "Great work" }, { today }), /Award must be one of/);
    assert.throws(() => parseAward({ employee: id, type: "month", date: "2026-13-01", reason: "Great work" }, { today }), /Period/);
    assert.throws(() => parseAward({ employee: id, type: "month", date: "2030-01-01", reason: "Great work" }, { today }), /between 2021 and 2027/);
    assert.throws(() => parseAward({ employee: id, type: "month", date: "2026-12-01", reason: "x".repeat(REASON_MAX + 1) }, { today }), /at most 300/);
    assert.throws(() => parseAward({ employee: id, type: "month", date: "2026-12-01", reason: "ok" }, { today }), /at least 5/);
    assert.throws(() => parseAward({ employee: id, type: "month", date: "2026-12-01", reason: 42 }, { today }), /must be text/);
  });

  test("an edit takes only what was sent, and something must be sent", () => {
    assert.deepEqual(parseAward({ reason: "A better reason" }, { partial: true, today }), { reason: "A better reason" });
    assert.throws(() => parseAward({}, { partial: true, today }), /Nothing to change/);
    assert.throws(() => parseAward({ reason: "   " }, { partial: true, today }), /Reason is required/);
  });

  test("current during its period only, and only while active", () => {
    const award = { status: "active", periodStart: "2026-12-07", periodEnd: "2026-12-13" };
    assert.equal(isCurrent(award, "2026-12-07"), true);
    assert.equal(isCurrent(award, "2026-12-13"), true);
    assert.equal(isCurrent(award, "2026-12-14"), false);
    assert.equal(isCurrent({ ...award, status: "withdrawn" }, "2026-12-10"), false);
  });
});
