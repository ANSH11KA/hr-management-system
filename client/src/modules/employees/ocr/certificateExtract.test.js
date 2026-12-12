// Certificate reader: five made-up layouts (fixtures/certificates.js).
// Run with `npm test`.
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { extractCertificateFields, levelFromText } from "./certificateExtract.js";
import { compareNames } from "./nameMatch.js";
import { CERTIFICATES } from "./fixtures/certificates.js";

const FIELDS = ["name", "course", "level", "specialization", "institution", "boardOrUniversity", "passingYear", "rollNumber", "marks"];

describe("five certificate layouts", () => {
  for (const cert of CERTIFICATES) {
    it(cert.title, () => {
      const read = extractCertificateFields(cert.lines.join("\n"));
      for (const key of FIELDS) {
        if (cert.expect[key] === undefined) continue;
        assert.equal(read[key]?.value, cert.expect[key], `${cert.key}: ${key}`);
      }
      if (cert.expect.marksType) assert.equal(read.marksType, cert.expect.marksType);
      assert.equal(compareNames(read.name?.value, cert.employee).status, cert.expect.nameMismatch ? "mismatch" : "match");
    });
  }

  it("a worked-out percentage (412 / 500) is never sure", () => {
    const read = extractCertificateFields(CERTIFICATES[1].lines.join("\n"));
    assert.equal(read.marks.sure, false);
  });
  it("labelled values are sure", () => {
    const read = extractCertificateFields(CERTIFICATES[3].lines.join("\n"));
    for (const key of ["name", "course", "passingYear", "rollNumber", "marks"]) assert.equal(read[key].sure, true, key);
  });
  it("a lone year with no label is a guess", () => {
    const read = extractCertificateFields("SOME COLLEGE\nAWARD 2015\nSigned");
    assert.deepEqual(read.passingYear, { value: "2015", sure: false });
  });
  it("nothing on a blank page; out-of-range marks are dropped", () => {
    const read = extractCertificateFields("");
    assert.equal(read.name, null);
    assert.equal(read.marks, null);
    assert.equal(extractCertificateFields("CGPA 14.2").marks, null);
    assert.equal(extractCertificateFields("Percentage: 140").marks, null);
  });
  it("levels from course names", () => {
    assert.equal(levelFromText("Doctor of Philosophy"), "Doctorate");
    assert.equal(levelFromText("Post-doctoral Fellowship"), "Post Doctorate");
    assert.equal(levelFromText("M.Tech"), "Post Graduate");
    assert.equal(levelFromText("B.Com"), "Graduate");
    assert.equal(levelFromText("Diploma in Mechanical Engineering"), "Vocational Education");
  });
});

describe("what the real reader returned (headless, five drawn certificates)", () => {
  it("a two-column layout: a wrapped college name and a label mid-line", () => {
    const read = extractCertificateFields(["Seat No. E204517 Candidate's Name ASHA RAO", "Centre: 0417 Stream: SCIENCE Name of the College: LAKEVIEW JUNIOR", "COLLEGE"].join("\n"));
    assert.equal(read.institution.value, "Lakeview Junior College");
    assert.equal(read.specialization.value, "Science");
  });
  it("logo noise before the university is dropped", () => {
    assert.equal(extractCertificateFields("o SOUTHGATE UNIVERSITY\nPROVISIONAL CERTIFICATE").boardOrUniversity.value, "Southgate University");
  });
  it("an examination title is never taken as the institution", () => {
    const read = extractCertificateFields("BOARD OF SCHOOL EDUCATION, NORTHLAND\nSECONDARY SCHOOL EXAMINATION (CLASS X) 2010\nMARKS STATEMENT CUM CERTIFICATE");
    assert.equal(read.institution, null);
    assert.equal(read.level.value, "Secondary Education");
  });
});
