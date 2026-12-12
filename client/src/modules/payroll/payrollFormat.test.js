// Simple payroll on the screen: monthly salary entry, the settings history
// wording, the plain note, and no browser popups in the payroll pages.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

import { SET_COMPANY_HINT, SIMPLE_MODE_NOTE, annualFromMonthly, isSimpleRun, salariesEmptyText, settingChangeText } from "./payrollFormat.js";

describe("simple payroll", () => {
  test("a monthly salary is saved as exactly 12 times that", () => {
    assert.equal(annualFromMonthly("30000"), 360000);
    assert.equal(annualFromMonthly(" 25000.50 "), 300006);
    for (const bad of ["", "0", "-5", "abc", "1,000", "10.123"]) assert.equal(annualFromMonthly(bad), null, bad);
  });

  test("the note matches the server's wording", () => {
    assert.equal(SIMPLE_MODE_NOTE, "No statutory deductions (PF, ESI, professional tax, TDS) are applied");
    const server = fs.readFileSync(new URL("../../../../server/src/modules/payroll/services/payrollSettingsRules.js", import.meta.url), "utf8");
    assert.ok(server.includes(`"${SIMPLE_MODE_NOTE}"`));
  });

  test("history lines say what changed in words", () => {
    assert.equal(settingChangeText({ field: "mode", from: "statutory", to: "simple" }), "Payroll mode: Statutory payroll → Simple payroll");
    assert.equal(settingChangeText({ field: "deductAbsences", from: false, to: true }), "Deduct absences: off → on");
    assert.equal(settingChangeText({ field: "rounding", from: { mode: "half_up", step: 100 }, to: { mode: "up", step: 1 } }), "Rounding: half_up, to the rupee → up, to the paisa");
  });

  test("a run is simple only when its own snapshot says so", () => {
    assert.equal(isSimpleRun({ snapshot: { settings: { mode: "simple" } } }), true);
    assert.equal(isSimpleRun({ snapshot: { settings: {} } }), false);
    assert.equal(isSimpleRun(null), false);
  });

  test("the pages used by simple payroll have no browser popups", () => {
    for (const file of ["components/SettingsTab.jsx", "components/RunDetail.jsx", "components/EntryPanel.jsx", "components/SalariesTab.jsx", "MyPayslipsPage.jsx", "../../pages/MyPayroll.jsx"]) {
      const source = fs.readFileSync(new URL(`./${file}`, import.meta.url), "utf8");
      assert.doesNotMatch(source, /window\.(confirm|prompt|alert)\(/, file);
    }
  });
});

describe("an empty Salaries list says why", () => {
  test("no active employees, and how many have no company, with what to do", () => {
    const three = salariesEmptyText({ rows: 0, withoutCompany: 3 });
    assert.equal(three.title, "No employees.");
    assert.deepEqual(three.lines, ["This company has no active employees.", "3 active employees have no company at all, so they are on no company's salary list.", SET_COMPANY_HINT]);
    assert.match(SET_COMPANY_HINT, /Employee Transfers, Correct a mistake/);
    assert.equal(salariesEmptyText({ rows: 0, withoutCompany: 1 }).lines[1], "1 active employee has no company at all, so it is on no company's salary list.");
  });
  test("everyone has a company, or an older API without the count: no extra lines", () => {
    assert.deepEqual(salariesEmptyText({ rows: 0, withoutCompany: 0 }).lines, ["This company has no active employees."]);
    assert.deepEqual(salariesEmptyText({ rows: 0 }).lines, ["This company has no active employees."]);
  });
  test("a search that matches nobody is not mistaken for an empty company", () => {
    assert.deepEqual(salariesEmptyText({ rows: 4, searching: true, withoutCompany: 2 }), { title: "No employee matches the search.", lines: [] });
  });
});
