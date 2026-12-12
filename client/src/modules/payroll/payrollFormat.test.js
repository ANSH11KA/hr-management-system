// Simple payroll on the screen: monthly salary entry, the settings history
// wording, the plain note, and no browser popups in the payroll pages.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

import { SIMPLE_MODE_NOTE, annualFromMonthly, isSimpleRun, settingChangeText } from "./payrollFormat.js";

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
