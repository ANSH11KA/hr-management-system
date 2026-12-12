// The education tabs (one per level), certifications and "education not
// applicable": the shared checks and what is stored. Records saved before
// keep working (the stored level values don't change).
import { describe, test } from "node:test";
import assert from "node:assert/strict";

import { EDUCATION_TABS, QUALIFICATION_LEVELS, STREAMS, backgroundToForm, checkBackground, educationByLevel, fieldsForLevel, guessLevel, levelLabel, normaliseBackground } from "../src/shared/validation/employeeBackground.js";

const ctx = { today: "2026-12-12", dob: "1995-06-15", ownPhone: "9876500000" };
const base = (extra = {}) => ({ education: [], certifications: [], emergencyContacts: [{ name: "Meera Iyer", relation: "Mother", phone: "9876543210", address: "12 Lake Road, Pune" }, {}], isFresher: true, employmentHistory: [], references: [{}, {}], ...extra });
const edu = (q) => checkBackground(base({ education: [q] }), ctx);
const cert = (c) => checkBackground(base({ certifications: [{ name: "AWS Solutions Architect", issuedBy: "Amazon Web Services", issueDate: "2024-05-10", ...c }] }), ctx);

describe("the tabs", () => {
  test("in order, over the stored levels; first two renamed on screen only", () => {
    assert.deepEqual(EDUCATION_TABS.map((t) => t.label), ["High School", "Intermediate", "Vocational", "Graduate", "Post Graduate", "Doctorate", "Post Doctorate"]);
    assert.deepEqual(EDUCATION_TABS.map((t) => t.level), QUALIFICATION_LEVELS);
    assert.equal(levelLabel("Secondary Education"), "High School");
    assert.equal(levelLabel("Higher Education"), "Intermediate");
    assert.deepEqual(STREAMS, ["Science", "Commerce", "Arts", "Other"]);
  });
  test("entries grouped by level, keeping their place in the list; unknown levels apart", () => {
    const groups = educationByLevel([{ level: "Graduate" }, { level: "Secondary Education" }, { level: "PhD" }, { level: "Graduate" }]);
    assert.deepEqual(groups.Graduate.map((g) => g.index), [0, 3]);
    assert.deepEqual(groups["Secondary Education"].map((g) => g.index), [1]);
    assert.deepEqual(groups[""].map((g) => g.index), [2]);
  });
  test("fields by tab", () => {
    const keys = (level) => fieldsForLevel(level).map(([k]) => k);
    assert.deepEqual(keys("Secondary Education"), ["boardOrUniversity", "institution", "passingYear", "marksType", "marks", "rollNumber"]);
    assert.deepEqual(keys("Higher Education"), ["stream", "boardOrUniversity", "institution", "passingYear", "marksType", "marks", "rollNumber"]);
    assert.deepEqual(keys("Vocational Education"), ["course", "institution", "passingYear"]);
    assert.deepEqual(keys("Graduate"), ["course", "specialization", "institution", "boardOrUniversity", "passingYear", "marksType", "marks", "rollNumber"]);
    assert.deepEqual(keys("Doctorate"), ["course", "boardOrUniversity", "passingYear"]);
    assert.deepEqual(keys("Post Doctorate"), ["course", "institution", "fromYear", "passingYear"]);
  });
});

describe("checks by tab", () => {
  test("High School: school and year required, no course; the level's name is stored as the course", () => {
    const e = edu({ level: "Secondary Education", boardOrUniversity: "CBSE" });
    assert.equal(e["education.0.institution"], "School is required.");
    assert.equal(e["education.0.passingYear"], "Year of passing is required.");
    assert.equal(e["education.0.course"], undefined);
    const q = { level: "Secondary Education", boardOrUniversity: "CBSE", institution: "Kendriya Vidyalaya", passingYear: "2011", marksType: "percentage", marks: "88", rollNumber: "1234567" };
    assert.deepEqual(edu(q), {});
    assert.equal(normaliseBackground(base({ education: [q] })).education[0].course, "High School");
  });
  test("Intermediate: stream from the list, kept only for Intermediate", () => {
    const q = { level: "Higher Education", stream: "Science", institution: "DAV School", passingYear: "2013" };
    assert.deepEqual(edu(q), {});
    assert.equal(edu({ ...q, stream: "Medicine" })["education.0.stream"], "Choose the stream.");
    assert.equal(normaliseBackground(base({ education: [q] })).education[0].stream, "Science");
    assert.equal(normaliseBackground(base({ education: [{ ...q, level: "Graduate", course: "B.Sc" }] })).education[0].stream, "");
  });
  test("the year check still uses the level and the date of birth", () => {
    assert.match(edu({ level: "Graduate", course: "B.Tech", institution: "Example College", passingYear: "2010" })["education.0.passingYear"], /born in 1995/);
    assert.equal(edu({ level: "Vocational Education", course: "Electrician", institution: "Govt ITI", passingYear: "2027" })["education.0.passingYear"], "Year can't be in the future.");
  });
  test("Doctorate: subject and university required", () => {
    const e = edu({ level: "Doctorate", passingYear: "2022" });
    assert.equal(e["education.0.course"], "Subject or thesis title is required.");
    assert.equal(e["education.0.boardOrUniversity"], "University is required.");
    assert.equal(e["education.0.institution"], undefined);
  });
  test("Post Doctorate: from year required, to year optional and not before it", () => {
    const q = { level: "Post Doctorate", course: "Protein folding", institution: "Example Institute", fromYear: "2023" };
    assert.deepEqual(edu(q), {});
    assert.equal(edu({ ...q, passingYear: "2022" })["education.0.passingYear"], "To year can't be before the from year.");
    assert.equal(edu({ ...q, fromYear: "" })["education.0.fromYear"], "From year is required.");
    const stored = normaliseBackground(base({ education: [{ ...q, passingYear: "2025" }] })).education[0];
    assert.deepEqual([stored.fromYear, stored.passingYear], [2023, 2025]);
  });
  test("marks and roll numbers checked as before", () => {
    assert.equal(edu({ level: "Graduate", course: "B.Com", institution: "Example College", passingYear: "2016", marksType: "cgpa", marks: "11" })["education.0.marks"], "CGPA is from 0 to 10.");
  });
  test("a tab's new, untouched entry (level only) is ignored; no tab is required", () => {
    assert.deepEqual(edu({ level: "Graduate", marksType: "percentage" }), {});
    assert.deepEqual(checkBackground(base(), ctx), {});
    assert.equal(normaliseBackground(base({ education: [{ level: "Graduate" }] })).education.length, 0);
  });
});

describe("education not applicable", () => {
  test("nothing checked and nothing stored", () => {
    const bg = base({ educationNotApplicable: true, education: [{ level: "Graduate", course: "B" }] });
    assert.deepEqual(checkBackground(bg, ctx), {});
    const stored = normaliseBackground(bg);
    assert.equal(stored.educationNotApplicable, true);
    assert.deepEqual(stored.education, []);
    assert.equal(backgroundToForm(stored).educationNotApplicable, true);
  });
});

describe("certifications", () => {
  test("name, issued by and issue date required; the rest optional", () => {
    assert.deepEqual(cert({}), {});
    const e = checkBackground(base({ certifications: [{ number: "ABC-1" }] }), ctx);
    assert.equal(e["certifications.0.name"], "Certificate name is required.");
    assert.equal(e["certifications.0.issuedBy"], "Issued by is required.");
    assert.equal(e["certifications.0.issueDate"], "Issue date is required.");
  });
  test("issue date not in the future; valid until not before it", () => {
    assert.equal(cert({ issueDate: "2026-12-13" })["certifications.0.issueDate"], "Issue date can't be in the future.");
    assert.equal(cert({ issueDate: "2026-02-30" })["certifications.0.issueDate"], "Enter a valid date.");
    assert.equal(cert({ validUntil: "2024-05-09" })["certifications.0.validUntil"], "Valid until can't be before the issue date.");
    assert.equal(cert({ validUntil: "2027-05-10" })["certifications.0.validUntil"], undefined, "valid until may be in the future");
  });
  test("the number: letters, digits, / . - only", () => {
    assert.ok(cert({ number: "A#1" })["certifications.0.number"]);
    assert.equal(cert({ number: "aws-sa-1234" })["certifications.0.number"], undefined);
  });
  test("stored trimmed, number upper case, empty entries left out, file linked", () => {
    const id = "6566a1b2c3d4e5f6a7b8c9d0";
    const stored = normaliseBackground(base({ certifications: [{ name: " AWS Solutions Architect ", issuedBy: "Amazon Web Services", issueDate: "2024-05-10", number: "aws-1", file: id }, {}] }));
    assert.deepEqual(stored.certifications, [{ name: "AWS Solutions Architect", issuedBy: "Amazon Web Services", issueDate: "2024-05-10", validUntil: "", number: "AWS-1", file: id }]);
  });
  test("at most 20", () => {
    const many = Array.from({ length: 21 }, () => ({ name: "Course", issuedBy: "Board", issueDate: "2024-01-01" }));
    assert.match(checkBackground(base({ certifications: many }), ctx).certifications, /At most 20/);
  });
});

describe("records saved before", () => {
  test("the old level values still open on their tab; an entry without a level gets one from its course", () => {
    const form = backgroundToForm({ education: [{ level: "Secondary Education", course: "10th", institution: "School", passingYear: 2011 }, { level: "", course: "B.Tech", institution: "College", passingYear: 2017 }, { course: "Something", institution: "X", passingYear: 2015 }] });
    assert.deepEqual(form.education.map((q) => q.level), ["Secondary Education", "Graduate", ""]);
    assert.deepEqual(form.certifications, []);
    assert.equal(form.educationNotApplicable, false);
  });
  test("level guesses", () => {
    assert.equal(guessLevel("12th"), "Higher Education");
    assert.equal(guessLevel("SSC"), "Secondary Education");
    assert.equal(guessLevel("MBA"), "Post Graduate");
    assert.equal(guessLevel("Ph.D"), "Doctorate");
    assert.equal(guessLevel("ITI Fitter"), "Vocational Education");
    assert.equal(guessLevel("Something"), "");
  });
  test("an entry with an old level not in the list asks for a level", () => {
    assert.equal(edu({ level: "PhD", course: "X", institution: "Y", passingYear: "2015" })["education.0.level"], "Choose the level.");
  });
});
