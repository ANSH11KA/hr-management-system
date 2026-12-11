// Auto-fill and auto-verify from documents (autoVerify.js).
import { describe, test } from "node:test";
import assert from "node:assert/strict";

import { applyVerified, chooseValue, editField, evaluate, fieldMarks, openChecks, splitName, summary } from "./autoVerify.js";
import { emptyForm } from "./formModel.js";

const ctx = { today: "2026-12-06" };
const AT = "2026-12-06T10:00:00.000Z";

const aadhaar = (extra = {}) => ({
  source: "secure-qr",
  name: "Asha Kumari Rao",
  dob: "1994-02-14",
  gender: "Female",
  aadhaarLast4: "2346",
  checksumValid: null,
  address: { pin: "560038", line1: "12, 3rd Cross", locality: "Indiranagar", city: "Bengaluru", district: "Bengaluru Urban", state: "Karnataka" },
  ...extra,
});
const pan = (extra = {}) => ({ pan: "ABCPR1234F", name: "ASHA KUMARI RAO", fatherName: "SURESH RAO", dob: "1994-02-14", ...extra });
const cheque = (extra = {}) => ({ holderName: "ASHA K RAO", ifsc: "HDFC0001234", accountNumber: "50100123456789", micr: "560240005", ...extra });

const withReads = (reads, form = emptyForm()) => ({ ...form, reads: { ...form.reads, ...reads } });
const row = (form, key) => evaluate(form, ctx).find((r) => r.key === key);

test("splitName", () => {
  assert.deepEqual(splitName("RAO ASHA KUMARI"), { firstName: "Rao", middleName: "Asha", lastName: "Kumari" });
  assert.deepEqual(splitName("asha"), { firstName: "Asha", middleName: "", lastName: "" });
});

describe("agreeing, valid values are filled everywhere and verified", () => {
  test("Aadhaar and PAN agree: name, DOB, PAN, Aadhaar last 4, address, gender", () => {
    const form = applyVerified(withReads({ aadhaar: aadhaar(), pan: pan() }), ctx);
    assert.equal(form.personal.firstName, "Asha");
    assert.equal(form.personal.middleName, "Kumari");
    assert.equal(form.personal.lastName, "Rao");
    assert.equal(form.personal.dateOfBirth, "1994-02-14");
    assert.equal(form.personal.gender, "Female");
    assert.equal(form.personal.fatherName, "Suresh Rao");
    assert.equal(form.identity.panNumber, "ABCPR1234F");
    assert.equal(form.identity.aadhaarLast4, "XXXX XXXX 2346");
    assert.equal(form.contact.current.pin, "560038");
    assert.equal(form.contact.current.city, "Bengaluru");
    assert.deepEqual(form.verified["personal.dateOfBirth"], { source: "Aadhaar + PAN", value: "1994-02-14" });
    assert.deepEqual(form.verified["identity.panNumber"], { source: "PAN", value: "ABCPR1234F" });
    const marks = fieldMarks(form, evaluate(form, ctx));
    assert.deepEqual(marks["personal.firstName"], { state: "verified", source: "Aadhaar + PAN" });
  });

  test("the header counts: details read, filled and verified, need a check", () => {
    const form = withReads({ aadhaar: aadhaar(), pan: pan({ dob: "1994-02-15" }) });
    assert.deepEqual(summary(evaluate(form, ctx)), { read: 12, verified: 11, check: 1 });
  });

  test("fuzzy name agreement keeps the fuller name", () => {
    const form = applyVerified(withReads({ aadhaar: aadhaar({ name: "Asha K Rao" }), pan: pan() }), ctx);
    assert.equal(form.personal.middleName, "Kumari");
  });

  test("cheque: holder, IFSC, account number, MICR; the confirmation stays empty", () => {
    const form = applyVerified(withReads({ cheque: cheque() }), ctx);
    assert.equal(form.bank.accountHolderName, "Asha K Rao");
    assert.equal(form.bank.ifscCode, "HDFC0001234");
    assert.equal(form.bank.accountNumber, "50100123456789");
    assert.equal(form.bank.confirmAccountNumber, "");
    assert.equal(form.verified["bank.micr"].source, "Cheque");
  });

  test("cheque MICR and the branch MICR (IFSC lookup) agree: verified by both", () => {
    const form = applyVerified(withReads({ cheque: cheque(), branch: { micr: "560240005" } }), ctx);
    assert.equal(form.verified["bank.micr"].source, "Cheque + IFSC lookup");
  });

  test("applying twice changes nothing", () => {
    const once = applyVerified(withReads({ aadhaar: aadhaar(), pan: pan() }), ctx);
    assert.equal(applyVerified(once, ctx), once);
  });
});

describe("conflicts and invalid values are not filled: Check", () => {
  test("DOB differs between Aadhaar and PAN", () => {
    const form = applyVerified(withReads({ aadhaar: aadhaar(), pan: pan({ dob: "1994-02-15" }) }), ctx);
    assert.equal(form.personal.dateOfBirth, "");
    const r = row(form, "dateOfBirth");
    assert.equal(r.status, "check");
    assert.equal(r.reason, "Aadhaar says 1994-02-14, PAN says 1994-02-15.");
    assert.deepEqual(r.options.map((o) => o.source), ["aadhaar", "pan"]);
    assert.deepEqual(fieldMarks(form, evaluate(form, ctx))["personal.dateOfBirth"], { state: "check", reason: r.reason });
  });

  test("names that don't match", () => {
    const form = applyVerified(withReads({ aadhaar: aadhaar(), pan: pan({ name: "RAVI SHANKAR" }) }), ctx);
    assert.equal(form.personal.firstName, "");
    assert.equal(row(form, "name").status, "check");
  });

  test("a value failing its rule: a company PAN, a bad IFSC, an under-18 DOB", () => {
    const form = applyVerified(withReads({ pan: pan({ pan: "AAACR1234K", dob: "2010-01-01" }), cheque: cheque({ ifsc: "HDFC1001234" }) }), ctx);
    assert.equal(form.identity.panNumber, "");
    assert.match(row(form, "panNumber").reason, /^PAN: .*4th letter must be P/);
    assert.equal(form.bank.ifscCode, "");
    assert.equal(row(form, "ifscCode").status, "check");
    assert.match(row(form, "dateOfBirth").reason, /at least 18/);
    assert.equal(form.personal.dateOfBirth, "");
  });

  test("a failed Aadhaar check digit", () => {
    const form = applyVerified(withReads({ aadhaar: aadhaar({ source: "ocr", checksumValid: false }) }), ctx);
    assert.equal(form.identity.aadhaarLast4, "");
    assert.match(row(form, "aadhaarLast4").reason, /check digit/);
  });

  test("cheque holder vs the employee's name (fuzzy)", () => {
    const matching = applyVerified(withReads({ aadhaar: aadhaar(), cheque: cheque() }), ctx);
    assert.equal(matching.bank.accountHolderName, "Asha K Rao");
    const other = applyVerified(withReads({ aadhaar: aadhaar(), cheque: cheque({ holderName: "RAVI SHANKAR" }) }), ctx);
    assert.equal(other.bank.accountHolderName, "");
    assert.match(row(other, "accountHolderName").reason, /doesn't match the employee's name \(Asha Kumari Rao\)/);
  });

  test("cheque MICR vs branch MICR mismatch", () => {
    const form = applyVerified(withReads({ cheque: cheque(), branch: { micr: "560240099" } }), ctx);
    assert.equal(form.bank.micr, "");
    assert.equal(row(form, "micr").status, "check");
  });

  test("Choose value fills it, marks it HR's and audits the choice; the check clears", () => {
    const start = withReads({ aadhaar: aadhaar(), pan: pan({ dob: "1994-02-15" }) });
    const form = chooseValue(start, "dateOfBirth", "pan", ctx, AT);
    assert.equal(form.personal.dateOfBirth, "1994-02-15");
    assert.equal(form.manual["personal.dateOfBirth"], true);
    assert.deepEqual(form.audit.at(-1), { field: "dateOfBirth", action: "value_chosen", source: "PAN", at: AT });
    assert.equal(fieldMarks(form, evaluate(form, ctx))["personal.dateOfBirth"], undefined);
    assert.equal(openChecks(form, ctx).length, 0);
  });

  test("openChecks lists what's left for Review", () => {
    const form = withReads({ aadhaar: aadhaar(), pan: pan({ dob: "1994-02-15" }) });
    assert.deepEqual(
      openChecks(form, ctx).map(({ path, label }) => ({ path, label })),
      [{ path: "personal.dateOfBirth", label: "Date of birth" }]
    );
  });
});

describe("HR's own values", () => {
  test("a field HR typed is never overwritten, and reported as kept", () => {
    let form = editField(emptyForm(), "identity.panNumber", "ABCPX9999Z", AT);
    form = applyVerified(withReads({ pan: pan() }, form), ctx);
    assert.equal(form.identity.panNumber, "ABCPX9999Z");
    assert.equal(form.verified["identity.panNumber"], undefined);
    assert.equal(row(form, "panNumber").status, "kept");
  });

  test("a typed value equal to the document's is verified", () => {
    let form = editField(emptyForm(), "identity.panNumber", "ABCPR1234F", AT);
    form = applyVerified(withReads({ pan: pan() }, form), ctx);
    assert.equal(form.verified["identity.panNumber"].source, "PAN");
  });

  test("editing a verified field removes the mark and audits it; documents don't put it back", () => {
    let form = applyVerified(withReads({ pan: pan() }), ctx);
    form = editField(form, "identity.panNumber", "ABCPR1234G", AT);
    assert.equal(form.verified["identity.panNumber"], undefined);
    assert.deepEqual(form.audit.at(-1), { field: "identity.panNumber", action: "verification_removed", source: "PAN", at: AT });
    form = applyVerified(form, ctx);
    assert.equal(form.identity.panNumber, "ABCPR1234G");
    assert.equal(fieldMarks(form, evaluate(form, ctx))["identity.panNumber"], undefined);
  });

  test("editing a field without a mark isn't audited", () => {
    const form = editField(emptyForm(), "personal.firstName", "Asha", AT);
    assert.equal(form.audit.length, 0);
    assert.equal(form.manual["personal.firstName"], true);
  });

  test("a check isn't shown on a field HR has filled in", () => {
    let form = withReads({ aadhaar: aadhaar(), pan: pan({ dob: "1994-02-15" }) });
    form = editField(form, "personal.dateOfBirth", "1994-02-14", AT);
    assert.equal(fieldMarks(form, evaluate(form, ctx))["personal.dateOfBirth"], undefined);
  });
});

describe("a PAN repaired from look-alike characters", () => {
  test("is not filled or verified: HR checks it and chooses it", () => {
    const form = applyVerified(withReads({ pan: pan({ panRepaired: true }) }), ctx);
    assert.equal(form.identity.panNumber, "");
    const r = row(form, "panNumber");
    assert.equal(r.status, "check");
    assert.match(r.reason, /corrected from the scan/);
    assert.deepEqual(r.options.map((o) => o.value), ["ABCPR1234F"]);
  });

  test("an unrepaired PAN is still verified", () => {
    assert.equal(row(withReads({ pan: pan({ panRepaired: false }) }), "panNumber").status, "verified");
  });
});
