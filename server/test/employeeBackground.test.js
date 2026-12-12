// Education, emergency contacts, previous employment and references: the
// shared checks (server and screen use the same file) and what is stored.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

import { QUALIFICATION_LEVELS, RELATIONS, backgroundToForm, checkBackground, emptyBackground, marksError, mobileDigits, normaliseBackground, passingYearError } from "../src/shared/validation/employeeBackground.js";

const ctx = { today: "2026-12-12", dob: "1995-06-15", ownPhone: "9876500000" };
const qualification = (extra = {}) => ({ level: "Graduate", course: "B.Tech", specialization: "Computer Science", institution: "Example Institute of Technology", boardOrUniversity: "Example University", passingYear: "2017", marksType: "cgpa", marks: "8.4", rollNumber: "EIT/2013/0457", ...extra });
const contact = (extra = {}) => ({ name: "Meera Iyer", relation: "Mother", relationOther: "", phone: "9876543210", email: "", address: "12 Lake Road, Pune 411001", ...extra });
const employer = (extra = {}) => ({ company: "Acme Software Pvt Ltd", designation: "Software Engineer", fromDate: "2018-01-08", toDate: "2022-03-31", reasonForLeaving: "", ...extra });
const reference = (extra = {}) => ({ name: "Ravi Menon", company: "Acme Software Pvt Ltd", designation: "Engineering Manager", phone: "9123456780", email: "ravi.menon@example.com", ...extra });
const full = (extra = {}) => ({ education: [qualification()], emergencyContacts: [contact(), {}], isFresher: false, employmentHistory: [employer()], references: [reference(), {}], ...extra });

test("the client copy is identical", () => {
  const server = fs.readFileSync(new URL("../src/shared/validation/employeeBackground.js", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  const client = fs.readFileSync(new URL("../../client/src/shared/employeeBackground.js", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  assert.equal(client, server, "copy server/src/shared/validation/employeeBackground.js to client/src/shared/employeeBackground.js");
});

describe("lists", () => {
  test("the seven levels and the relations with Other", () => {
    assert.deepEqual(QUALIFICATION_LEVELS, ["Secondary Education", "Higher Education", "Vocational Education", "Graduate", "Post Graduate", "Doctorate", "Post Doctorate"]);
    assert.ok(RELATIONS.includes("Other"));
  });
});

describe("a complete, valid background", () => {
  test("no errors", () => assert.deepEqual(checkBackground(full(), ctx), {}));
  test("the second contact and reference may be left empty", () => assert.deepEqual(checkBackground(full({ emergencyContacts: [contact()], references: [reference()] }), ctx), {}));
});

describe("emergency contacts", () => {
  test("the first is required; each field named", () => {
    const e = checkBackground(full({ emergencyContacts: [{}, {}] }), ctx);
    assert.equal(e["emergencyContacts.0.name"], "Name is required.");
    assert.equal(e["emergencyContacts.0.relation"], "Choose the relation.");
    assert.equal(e["emergencyContacts.0.phone"], "Phone is required.");
    assert.equal(e["emergencyContacts.0.address"], "Address is required.");
    assert.equal(e["emergencyContacts.1.name"], undefined);
  });
  test("a second contact, once started, needs its required fields", () => {
    const e = checkBackground(full({ emergencyContacts: [contact(), { name: "Arjun Iyer" }] }), ctx);
    assert.ok(e["emergencyContacts.1.phone"] && e["emergencyContacts.1.relation"] && e["emergencyContacts.1.address"]);
  });
  test("Other needs the relation written", () => {
    assert.equal(checkBackground(full({ emergencyContacts: [contact({ relation: "Other" })] }), ctx)["emergencyContacts.0.relationOther"], "Relation is required.");
    assert.equal(checkBackground(full({ emergencyContacts: [contact({ relation: "Other", relationOther: "Neighbour" })] }), ctx)["emergencyContacts.0.relationOther"], undefined);
  });
  test("Indian mobile numbers, with +91 or 0 accepted; not the employee's own; the two not the same", () => {
    assert.equal(mobileDigits("+91 98765-43210"), "9876543210");
    assert.equal(mobileDigits("09876543210"), "9876543210");
    assert.match(checkBackground(full({ emergencyContacts: [contact({ phone: "5876543210" })] }), ctx)["emergencyContacts.0.phone"], /starts with 6, 7, 8 or 9/);
    assert.match(checkBackground(full({ emergencyContacts: [contact({ phone: "98765" })] }), ctx)["emergencyContacts.0.phone"], /10 digits|digits/);
    assert.match(checkBackground(full({ emergencyContacts: [contact({ phone: "+91 98765 00000" })] }), ctx)["emergencyContacts.0.phone"], /own number/);
    assert.match(checkBackground(full({ emergencyContacts: [contact(), contact({ name: "Arjun Iyer", relation: "Brother", phone: "+91 9876543210" })] }), ctx)["emergencyContacts.1.phone"], /same phone number/);
  });
  test("email optional but checked; names and addresses by type and length", () => {
    assert.equal(checkBackground(full({ emergencyContacts: [contact({ email: "meera@" })] }), ctx)["emergencyContacts.0.email"], "Enter a valid email address.");
    assert.match(checkBackground(full({ emergencyContacts: [contact({ name: "Meera 2" })] }), ctx)["emergencyContacts.0.name"], /^Name/);
    assert.match(checkBackground(full({ emergencyContacts: [contact({ address: "x".repeat(301) })] }), ctx)["emergencyContacts.0.address"], /^Address/);
  });
});

describe("education", () => {
  test("level from the list; course, institution and year required", () => {
    const e = checkBackground(full({ education: [{ level: "PhD", marks: "70" }] }), ctx);
    assert.equal(e["education.0.level"], "Choose the level.");
    assert.equal(e["education.0.course"], "Course or degree is required.");
    assert.equal(e["education.0.institution"], "Institution is required.");
    assert.equal(e["education.0.passingYear"], "Year of passing is required.");
  });
  test("a wholly empty entry is ignored", () => assert.deepEqual(checkBackground(full({ education: [qualification(), {}] }), ctx), {}));
  test("year of passing: not in the future, sensible against the date of birth and level", () => {
    assert.equal(passingYearError("2027", { today: ctx.today }), "Year of passing can't be in the future.");
    assert.match(passingYearError("2010", { level: "Graduate", today: ctx.today, dob: ctx.dob }), /born in 1995/);
    assert.equal(passingYearError("2010", { level: "Secondary Education", today: ctx.today, dob: ctx.dob }), "");
    assert.equal(passingYearError("17", {}), "Enter a 4-digit year.");
  });
  test("marks: percentage 0-100, CGPA 0-10, up to 2 decimals", () => {
    assert.equal(marksError("100", "percentage"), "");
    assert.equal(marksError("100.5", "percentage"), "Percentage is from 0 to 100.");
    assert.equal(marksError("10", "cgpa"), "");
    assert.equal(marksError("10.01", "cgpa"), "CGPA is from 0 to 10.");
    assert.equal(marksError("8.456", "cgpa"), "Enter a number, up to 2 decimals.");
    assert.equal(marksError("-1", "percentage"), "Enter a number, up to 2 decimals.");
  });
  test("roll number optional; letters, digits, / . - only; at most 30", () => {
    assert.equal(checkBackground(full({ education: [qualification({ rollNumber: "" })] }), ctx)["education.0.rollNumber"], undefined);
    assert.ok(checkBackground(full({ education: [qualification({ rollNumber: "A#1" })] }), ctx)["education.0.rollNumber"]);
    assert.match(checkBackground(full({ education: [qualification({ rollNumber: "1".repeat(31) })] }), ctx)["education.0.rollNumber"], /at most 30/);
  });
});

describe("fresher, previous employment and references", () => {
  test("not a fresher: an employer and the first reference are required", () => {
    const e = checkBackground(full({ employmentHistory: [], references: [{}, {}] }), ctx);
    assert.equal(e.employmentHistory, "Add the previous employer, or tick Fresher.");
    assert.equal(e["references.0.name"], "Name is required.");
    assert.equal(e["references.0.email"], "Email is required.");
  });
  test("a fresher: neither is required, and nothing of them is stored", () => {
    const bg = full({ isFresher: true, employmentHistory: [employer({ fromDate: "bad" })], references: [{}, {}] });
    assert.deepEqual(checkBackground(bg, ctx), {});
    const stored = normaliseBackground(bg);
    assert.deepEqual([stored.employmentHistory, stored.references], [[], []]);
  });
  test("dates: real, not in the future, 'to' not before 'from', not before age 14", () => {
    assert.equal(checkBackground(full({ employmentHistory: [employer({ toDate: "2027-01-01" })] }), ctx)["employmentHistory.0.toDate"], "To date can't be in the future.");
    assert.equal(checkBackground(full({ employmentHistory: [employer({ fromDate: "2022-04-01", toDate: "2022-03-31" })] }), ctx)["employmentHistory.0.toDate"], "To date can't be before the from date.");
    assert.equal(checkBackground(full({ employmentHistory: [employer({ fromDate: "2008-01-01" })] }), ctx)["employmentHistory.0.fromDate"], "From date is before the employee turned 14.");
    assert.equal(checkBackground(full({ employmentHistory: [employer({ fromDate: "2022-02-30" })] }), ctx)["employmentHistory.0.fromDate"], "Enter a valid date.");
  });
  test("reason for leaving optional, at most 300 characters; no salary field is stored", () => {
    assert.match(checkBackground(full({ employmentHistory: [employer({ reasonForLeaving: "x".repeat(301) })] }), ctx)["employmentHistory.0.reasonForLeaving"], /at most 300/);
    const stored = normaliseBackground(full({ employmentHistory: [employer({ salary: "900000", lastSalary: "1" })] }));
    assert.deepEqual(Object.keys(stored.employmentHistory[0]).sort(), ["company", "designation", "experienceLetter", "fromDate", "reasonForLeaving", "toDate"]);
  });
  test("references: phone and email checked", () => {
    const e = checkBackground(full({ references: [reference({ phone: "12345", email: "nope" })] }), ctx);
    assert.ok(e["references.0.phone"] && e["references.0.email"]);
  });
});

describe("what is stored", () => {
  test("trimmed; phones 10 digits; emails lower case; numbers; empty entries left out; roll numbers upper case", () => {
    const stored = normaliseBackground(full({ education: [qualification({ rollNumber: " eit/2013/0457 ", marks: "8.40" }), {}], emergencyContacts: [contact({ phone: "+91 98765 43210", email: "Meera@Example.com " }), {}] }));
    assert.equal(stored.education.length, 1);
    assert.equal(stored.education[0].passingYear, 2017);
    assert.equal(stored.education[0].marks, 8.4);
    assert.equal(stored.education[0].rollNumber, "EIT/2013/0457");
    assert.equal(stored.emergencyContacts.length, 1);
    assert.equal(stored.emergencyContacts[0].phone, "9876543210");
    assert.equal(stored.emergencyContacts[0].email, "meera@example.com");
  });
  test("back into the form: two contact and reference slots", () => {
    const form = backgroundToForm(normaliseBackground(full()));
    assert.equal(form.emergencyContacts.length, 2);
    assert.equal(form.references.length, 2);
    assert.equal(form.education[0].passingYear, 2017);
    assert.deepEqual(backgroundToForm({}).emergencyContacts.length, emptyBackground().emergencyContacts.length);
  });
});
