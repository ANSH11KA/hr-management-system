// Certificate reader rules: the same as the PAN reader's. Nothing filled
// silently, guesses unticked, a different name warned about.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

import { nameCheck, suggestionsFrom } from "./certificateSuggestions.js";
import { extractCertificateFields } from "../../modules/employees/ocr/certificateExtract.js";
import { CERTIFICATES } from "../../modules/employees/ocr/fixtures/certificates.js";

describe("suggestions", () => {
  const read = { course: { value: "B.Com", sure: true }, passingYear: { value: "2016", sure: false }, institution: { value: "Example College", sure: true } };
  it("sure values ticked, guesses unticked", () => {
    const rows = suggestionsFrom(read, {});
    assert.deepEqual(rows.map((r) => [r.key, r.ticked]), [["course", true], ["institution", true], ["passingYear", false]]);
  });
  it("a value that would replace what is typed starts unticked and says so", () => {
    const rows = suggestionsFrom(read, { course: "B.Sc" });
    const course = rows.find((r) => r.key === "course");
    assert.equal(course.ticked, false);
    assert.equal(course.replaces, "B.Sc");
    assert.equal(rows.find((r) => r.key === "institution").ticked, true);
  });
  it("the same value already typed is not a replacement", () => {
    assert.equal(suggestionsFrom(read, { course: "b.com" })[0].replaces, "");
  });
  it("a worked-out percentage (Class XII totals) starts unticked", () => {
    const rows = suggestionsFrom(extractCertificateFields(CERTIFICATES[1].lines.join("\n")), {});
    assert.equal(rows.find((r) => r.key === "marks").ticked, false);
  });
});

describe("name on the certificate", () => {
  it("warns when it isn't the employee's", () => {
    const check = nameCheck({ name: { value: "Ravi Kumar", sure: true } }, "Asha Rao");
    assert.equal(check.tone, "warn");
    assert.match(check.text, /doesn't match the employee's name \(Asha Rao\)/);
  });
  it("matches regardless of case, titles and middle names", () => {
    assert.equal(nameCheck({ name: { value: "MS. ASHA R RAO", sure: true } }, "Asha Rao").tone, "");
  });
  it("says when no name could be read, or the employee's name isn't entered yet", () => {
    assert.equal(nameCheck({}, "Asha Rao").tone, "info");
    assert.match(nameCheck({ name: { value: "Asha Rao" } }, "").text, /Enter the employee's name/);
  });
});

describe("screens", () => {
  it("no browser popups in the new screens", () => {
    for (const file of ["CertificateReader.jsx", "BackgroundEditors.jsx", "EmployeeBackgroundPanel.jsx", "MyBackground.jsx", "BackgroundView.jsx"]) {
      const src = fs.readFileSync(new URL(`./${file}`, import.meta.url), "utf8");
      assert.doesNotMatch(src, /window\.(alert|confirm|prompt)\(|[^.\w](alert|confirm|prompt)\(/, file);
    }
  });
});
