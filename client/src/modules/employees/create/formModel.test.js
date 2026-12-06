// Run with `npm test` (node --test).
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import {
  SECTION_KEYS,
  allStatuses,
  blockingItems,
  canCreate,
  emptyForm,
  formFromDraft,
  sectionStatus,
  toCreatePayload,
  toDraftData,
} from "./formModel.js";

const today = "2026-12-06";

const complete = () => {
  const form = emptyForm();
  Object.assign(form.personal, { firstName: "Asha", lastName: "Rao", dateOfBirth: "1994-02-14", gender: "Female" });
  Object.assign(form.identity, { aadhaarLast4: "0123", panNumber: "abcpr1234k" });
  form.contact.phone = "98765 43210";
  Object.assign(form.contact.current, { pin: "560038", line1: "12, 100 Feet Road", city: "Bengaluru", state: "Karnataka" });
  Object.assign(form.job, { employeeId: "EMP100", department: "Engineering", joiningDate: "2026-12-15" });
  Object.assign(form.bank, { accountHolderName: "ASHA RAO", accountNumber: "50100123456789", confirmAccountNumber: "50100123456789", ifscCode: "hdfc0001234" });
  form.login.email = "asha.rao@example.com";
  return form;
};

describe("sections", () => {
  it("has the 9 sections in order", () => {
    assert.deepEqual(SECTION_KEYS, ["personal", "identity", "contact", "job", "bank", "education", "documents", "login", "review"]);
  });

  it("an empty form: nothing started, review needs attention, can't create", () => {
    const statuses = allStatuses(emptyForm(), { today });
    assert.equal(statuses.personal, "not_started");
    assert.equal(statuses.documents, "not_started");
    assert.equal(statuses.review, "attention");
    assert.equal(canCreate(emptyForm(), { today }), false);
  });

  it("partly filled -> needs attention; complete -> done", () => {
    const form = emptyForm();
    form.personal.firstName = "Asha";
    assert.equal(sectionStatus(form, "personal", { today }), "attention");
    assert.equal(sectionStatus(complete(), "personal", { today }), "done");
  });

  it("a complete form can be created; optional sections don't block", () => {
    const form = complete();
    assert.deepEqual(blockingItems(form, { today }), []);
    assert.equal(canCreate(form, { today }), true);
    assert.equal(sectionStatus(form, "education", { today }), "not_started");
    assert.equal(sectionStatus(form, "review", { today }), "done");
  });
});

describe("rules", () => {
  it("PAN must be an individual's", () => {
    const form = complete();
    form.identity.panNumber = "AAACR1234K";
    assert.equal(sectionStatus(form, "identity", { today }), "attention");
    assert.equal(canCreate(form, { today }), false);
  });

  it("the account number must be typed twice and match", () => {
    const form = complete();
    form.bank.confirmAccountNumber = "";
    assert.ok(blockingItems(form, { today }).find((b) => b.section === "bank").items.some((item) => /confirm/.test(item)));
    form.bank.confirmAccountNumber = "50100123456780";
    assert.ok(blockingItems(form, { today }).find((b) => b.section === "bank").items.includes("The account numbers don't match."));
  });

  it("permanent address only when not the same as current", () => {
    const form = complete();
    form.contact.permanentSame = false;
    assert.equal(canCreate(form, { today }), false);
    Object.assign(form.contact.permanent, { pin: "110001", line1: "1 Janpath", city: "New Delhi", state: "Delhi" });
    assert.equal(canCreate(form, { today }), true);
  });

  it("biometric attendance needs consent with a date and method", () => {
    const form = complete();
    form.attendance.mode = "biometric";
    assert.equal(canCreate(form, { today }), false);
    Object.assign(form.attendance, { consentGiven: true, consentDate: "2026-12-05", consentMethod: "signed_form" });
    assert.equal(canCreate(form, { today }), true);
    form.attendance.consentDate = "2026-12-07";
    assert.equal(canCreate(form, { today }), false, "not in the future");
  });

  it("under-18 date of birth is refused", () => {
    const form = complete();
    form.personal.dateOfBirth = "2010-01-01";
    assert.equal(sectionStatus(form, "personal", { today }), "attention");
  });

  it("optional sections block only on what was entered wrongly", () => {
    const form = complete();
    form.education.items = [{ qualification: "", passingYear: "1900" }];
    assert.equal(canCreate(form, { today }), false);
    form.education.items = [{ qualification: "B.E.", passingYear: "2016" }];
    assert.equal(canCreate(form, { today }), true);
    assert.equal(canCreate(form, { today, files: [{ type: "" }] }), false, "a document needs a type");
    assert.equal(canCreate(form, { today, files: [{ type: "Resume" }] }), true);
  });
});

describe("request and draft", () => {
  it("maps the form to the create request", () => {
    const payload = toCreatePayload(complete(), { draftId: "d1" });
    assert.equal(payload.email, "asha.rao@example.com");
    assert.equal(payload.phone, "9876543210");
    assert.equal(payload.personal.panNumber, "ABCPR1234K");
    assert.equal(payload.personal.aadhaarLast4, "0123");
    assert.equal(payload.bank.ifscCode, "HDFC0001234");
    assert.equal(payload.contact.permanentAddress.addressLine, "12, 100 Feet Road", "same as current");
    assert.equal(payload.contact.currentAddress.pincode, "560038");
    assert.deepEqual(payload.attendance, { mode: "web", deviceUserId: "", biometricConsent: { given: false } });
    assert.equal(payload.draftId, "d1");
    assert.equal(payload.password, undefined, "HR never sends a password");
    assert.equal(JSON.stringify(payload).includes("confirmAccountNumber"), false);
  });

  it("the draft leaves out the account number confirmation and round-trips", () => {
    const form = complete();
    const data = toDraftData(form);
    assert.equal(data.bank.confirmAccountNumber, undefined);
    const back = formFromDraft(JSON.parse(JSON.stringify(data)));
    assert.equal(back.personal.firstName, "Asha");
    assert.equal(back.bank.confirmAccountNumber, "", "typed again after reload");
    assert.equal(back.contact.current.pin, "560038");
  });

  it("unknown or missing draft keys fall back to defaults", () => {
    const back = formFromDraft({ personal: { firstName: "X", hacked: 1 }, junk: true });
    assert.equal(back.personal.firstName, "X");
    assert.equal(back.personal.hacked, undefined);
    assert.equal(back.junk, undefined);
    assert.equal(back.attendance.mode, "web");
  });
});
