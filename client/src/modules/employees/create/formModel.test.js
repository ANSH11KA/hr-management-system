// Run with `npm test` (node --test).
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import {
  SECTION_KEYS,
  allStatuses,
  canCreate,
  cleanInput,
  emptyForm,
  fieldError,
  fieldsFor,
  findField,
  formFromDraft,
  inputProps,
  problems,
  sectionStatus,
  toCreatePayload,
  toDraftData,
} from "./formModel.js";

const today = "2026-12-06";
const ctx = { today };

const complete = () => {
  const form = emptyForm();
  Object.assign(form.personal, { firstName: "Asha", lastName: "Rao", dateOfBirth: "1994-02-14", gender: "Female" });
  Object.assign(form.identity, { aadhaarLast4: "XXXX XXXX 0123", panNumber: "abcpr1234k" });
  form.contact.phone = "9876543210";
  Object.assign(form.contact.current, { pin: "560038", line1: "12, 100 Feet Road", city: "Bengaluru", state: "Karnataka" });
  Object.assign(form.job, { employeeId: "EMP100", department: "Engineering", joiningDate: "2026-12-15" });
  Object.assign(form.bank, { accountHolderName: "Asha Rao", accountNumber: "50100123456789", confirmAccountNumber: "50100123456789", ifscCode: "hdfc0001234" });
  form.login.email = "asha.rao@example.com";
  return form;
};
const messageFor = (form, path, c = ctx) => problems(form, c).find((p) => p.path === path)?.message;

describe("sections", () => {
  it("Identity first, then Personal, Contact, Job, Bank, Education, Documents, Access, Review", () => {
    assert.deepEqual(SECTION_KEYS, ["identity", "personal", "contact", "job", "bank", "education", "documents", "login", "review"]);
  });

  it("an empty form: nothing started, review needs attention, can't create", () => {
    const statuses = allStatuses(emptyForm(), ctx);
    assert.equal(statuses.personal, "not_started");
    assert.equal(statuses.documents, "not_started");
    assert.equal(statuses.review, "attention");
    assert.equal(canCreate(emptyForm(), ctx), false);
  });

  it("partly filled -> needs attention; complete -> done", () => {
    const form = emptyForm();
    form.personal.firstName = "Asha";
    assert.equal(sectionStatus(form, "personal", ctx), "attention");
    assert.equal(sectionStatus(complete(), "personal", ctx), "done");
  });

  it("a complete form can be created; optional sections don't block", () => {
    const form = complete();
    assert.deepEqual(problems(form, ctx), []);
    assert.equal(canCreate(form, ctx), true);
    assert.equal(sectionStatus(form, "education", ctx), "not_started");
    assert.equal(sectionStatus(form, "review", ctx), "done");
  });

  it("an invalid value in a section nobody started still shows", () => {
    const form = emptyForm();
    form.statutory.uan = "123";
    assert.equal(sectionStatus(form, "bank", ctx), "attention");
  });
});

describe("every field has a rule or a check", () => {
  it("fields with a shared rule, or their own check, or a select / required-only", () => {
    const withoutRule = fieldsFor(complete())
      .filter((f) => !f.rule && !f.check)
      .map((f) => f.path);
    assert.deepEqual(withoutRule, ["job.employmentType", "attendance.consentMethod"], "selects only");
  });

  it("required messages name the field", () => {
    assert.equal(messageFor(emptyForm(), "personal.firstName"), "First name is required.");
    assert.equal(messageFor(emptyForm(), "identity.panNumber"), "PAN is required.");
  });

  it("rule messages name the field", () => {
    const form = complete();
    form.personal.fatherName = "S1";
    assert.equal(messageFor(form, "personal.fatherName"), "Father's name has characters it can't contain.");
    form.contact.current.city = "Sector 5";
    assert.equal(messageFor(form, "contact.current.city"), "City has characters it can't contain.");
  });

  it("typing: blocked characters and input hints come from the rule", () => {
    const form = emptyForm();
    assert.equal(cleanInput(findField(form, "personal.firstName"), "As4ha"), "Asha");
    assert.equal(cleanInput(findField(form, "contact.phone"), "98a76"), "9876");
    assert.equal(cleanInput(findField(form, "identity.panNumber"), "abc pe"), "ABCPE");
    assert.deepEqual(inputProps(findField(form, "contact.current.pin")), { maxLength: 6, inputMode: "numeric" });
    assert.equal(cleanInput(findField(form, "job.employeeId"), "E 1"), "E 1", "no rule: unchanged");
  });

  it("fieldError: empty optional fields pass", () => {
    assert.equal(fieldError(findField(emptyForm(), "contact.alternatePhone"), emptyForm(), ctx), "");
  });
});

describe("rules in the form", () => {
  it("address places: PIN-directory names with digits are accepted as they are", () => {
    const form = complete();
    form.contact.current.locality = "R K Puram Sect12";
    assert.match(messageFor(form, "contact.current.locality"), /characters it can't contain/);

    const withNames = { ...ctx, placeNames: new Set(["R K PURAM SECT12", "DELHI"]) };
    assert.equal(messageFor(form, "contact.current.locality", withNames), undefined);
    assert.equal(canCreate(form, withNames), true);

    // Typing isn't cleaned again (AddressFields cleans what isn't a directory name).
    assert.equal(cleanInput(findField(form, "contact.current.locality"), "R K Puram Sect12"), "R K Puram Sect12");
    assert.equal(toCreatePayload(form).contact.currentAddress.locality, "R K Puram Sect12");
    // Other place fields still block digits.
    assert.equal(cleanInput(findField(form, "job.workLocation"), "Pune 2"), "Pune ");
  });

  it("PAN must be an individual's", () => {
    const form = complete();
    form.identity.panNumber = "AAACR1234K";
    assert.match(messageFor(form, "identity.panNumber"), /4th letter must be P/);
    assert.equal(canCreate(form, ctx), false);
  });

  it("Aadhaar: last 4, masked, or a valid full number", () => {
    const form = complete();
    form.identity.aadhaarLast4 = "2341 2341 2345";
    assert.match(messageFor(form, "identity.aadhaarLast4"), /check digit/);
    form.identity.aadhaarLast4 = "2346";
    assert.equal(messageFor(form, "identity.aadhaarLast4"), undefined);
  });

  it("the account number must be typed twice and match", () => {
    const form = complete();
    form.bank.confirmAccountNumber = "";
    assert.equal(messageFor(form, "bank.confirmAccountNumber"), "Account number (typed again) is required.");
    form.bank.confirmAccountNumber = "50100123456780";
    assert.equal(messageFor(form, "bank.confirmAccountNumber"), "The account numbers don't match.");
  });

  it("permanent address only when not the same as current", () => {
    const form = complete();
    form.contact.permanentSame = false;
    assert.equal(canCreate(form, ctx), false);
    Object.assign(form.contact.permanent, { pin: "110001", line1: "1 Janpath", city: "New Delhi", state: "Delhi" });
    assert.equal(canCreate(form, ctx), true);
  });

  it("biometric attendance needs consent with a date and method", () => {
    const form = complete();
    form.attendance.mode = "biometric";
    assert.equal(canCreate(form, ctx), false);
    Object.assign(form.attendance, { consentGiven: true, consentDate: "2026-12-05", consentMethod: "signed_form" });
    assert.equal(canCreate(form, ctx), true);
    form.attendance.consentDate = "2026-12-07";
    assert.equal(canCreate(form, ctx), false, "not in the future");
  });

  it("DOB 18+, DOJ after the 18th birthday and at most 180 days ahead", () => {
    const form = complete();
    form.personal.dateOfBirth = "2010-01-01";
    assert.match(messageFor(form, "personal.dateOfBirth"), /at least 18/);
    form.personal.dateOfBirth = "1994-02-14";
    form.job.joiningDate = "2010-01-01";
    assert.match(messageFor(form, "job.joiningDate"), /turned 18/);
    form.job.joiningDate = "2027-12-01";
    assert.match(messageFor(form, "job.joiningDate"), /180 days/);
  });

  it("job numbers: probation, notice, CTC", () => {
    const form = complete();
    Object.assign(form.job, { probationMonths: "30", noticeDays: "200", annualCtc: "500" });
    assert.match(messageFor(form, "job.probationMonths"), /0 and 24/);
    assert.match(messageFor(form, "job.noticeDays"), /0 and 180/);
    assert.match(messageFor(form, "job.annualCtc"), /1,000/);
  });

  it("optional sections block only on what was entered wrongly", () => {
    const form = complete();
    form.education.items = [{ qualification: "", passingYear: "1900" }];
    assert.equal(canCreate(form, ctx), false);
    form.education.items = [{ qualification: "B.E.", passingYear: "2016", marks: "8.4" }];
    assert.equal(canCreate(form, ctx), true);
    assert.equal(canCreate(form, { today, files: [{ type: "" }] }), false, "a document needs a type");
    assert.equal(canCreate(form, { today, files: [{ type: "Resume" }] }), true);
  });
});

describe("request and draft", () => {
  it("maps the form to the create request (normalized)", () => {
    const form = complete();
    form.personal.firstName = " Asha ";
    form.job.annualCtc = "600000";
    form.job.noticeDays = "30";
    form.identity.passportNumber = "k1234567";
    const payload = toCreatePayload(form, { draftId: "d1" });
    assert.equal(payload.email, "asha.rao@example.com");
    assert.equal(payload.phone, "9876543210");
    assert.equal(payload.personal.firstName, "Asha");
    assert.equal(payload.personal.panNumber, "ABCPR1234K");
    assert.equal(payload.personal.aadhaarLast4, "0123");
    assert.equal(payload.personal.passportNumber, "K1234567");
    assert.equal(payload.bank.ifscCode, "HDFC0001234");
    assert.equal(payload.annualCtc, "600000");
    assert.equal(payload.noticePeriodDays, "30");
    assert.equal(payload.contact.permanentAddress.addressLine, "12, 100 Feet Road", "same as current");
    assert.equal(payload.contact.currentAddress.pincode, "560038");
    assert.deepEqual(payload.attendance, { mode: "web", deviceUserId: "", biometricConsent: { given: false } });
    assert.equal(payload.draftId, "d1");
    assert.equal(payload.password, undefined, "HR never sends a password");
    assert.equal(JSON.stringify(payload).includes("confirmAccountNumber"), false);
  });

  it("verification: verified fields (still holding the document's value) and the audit, no values", () => {
    const form = complete();
    form.verified = { "identity.panNumber": { source: "PAN", value: "abcpr1234k" }, "personal.lastName": { source: "Aadhaar", value: "Kumar" } };
    form.audit = [{ field: "personal.lastName", action: "verification_removed", source: "Aadhaar", at: "2026-12-06T10:00:00.000Z" }];
    const { verification } = toCreatePayload(form);
    assert.deepEqual(verification.verified, [{ field: "identity.panNumber", source: "PAN" }]);
    assert.deepEqual(verification.audit, form.audit);
  });

  it("the draft leaves out the confirmation and any full Aadhaar number, and round-trips", () => {
    const form = complete();
    form.verified = { "personal.firstName": { source: "PAN", value: "Asha" } };
    const data = toDraftData(form);
    assert.equal(data.bank.confirmAccountNumber, undefined);
    assert.equal(data.identity.aadhaarLast4, "XXXX XXXX 0123");
    assert.equal(toDraftData({ ...form, identity: { ...form.identity, aadhaarLast4: "234123412345" } }).identity.aadhaarLast4, "");
    const back = formFromDraft(JSON.parse(JSON.stringify(data)));
    assert.equal(back.personal.firstName, "Asha");
    assert.equal(back.bank.confirmAccountNumber, "", "typed again after reload");
    assert.equal(back.contact.current.pin, "560038");
    assert.deepEqual(back.verified, form.verified);
  });

  it("unknown or missing draft keys fall back to defaults", () => {
    const back = formFromDraft({ personal: { firstName: "X", hacked: 1 }, junk: true });
    assert.equal(back.personal.firstName, "X");
    assert.equal(back.personal.hacked, undefined);
    assert.equal(back.junk, undefined);
    assert.equal(back.attendance.mode, "web");
  });
});
