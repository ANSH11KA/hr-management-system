// Run with `npm test` (node --test).
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { emptyForm } from "./formModel.js";
import { aadhaarRows, applyRead, chequeRows, micrCheck, panRows, splitName, storedRead } from "./documentReads.js";

describe("splitName", () => {
  it("splits and title-cases", () => {
    assert.deepEqual(splitName("ASHA KUMARI RAO"), { firstName: "Asha", middleName: "Kumari", lastName: "Rao" });
    assert.deepEqual(splitName("Ravi"), { firstName: "Ravi", middleName: "", lastName: "" });
  });
});

describe("Aadhaar", () => {
  const read = { source: "secure-qr", aadhaarLast4: "0123", checksumValid: null, name: "Asha Rao", dob: "1994-02-14", gender: "F", address: { line1: "12 MG Road", city: "Bengaluru", state: "Karnataka", pin: "560001" } };

  it("rows show the number masked; the address goes to the current address", () => {
    const rows = aadhaarRows(read, emptyForm());
    const number = rows.find((r) => r.field === "aadhaarLast4");
    assert.equal(number.extractedLabel, "XXXX XXXX 0123");
    assert.equal(rows.find((r) => r.field === "gender").extracted, "Female");
    assert.ok(rows.find((r) => r.field === "address"));
  });

  it("a failed checksum is a warning", () => {
    const rows = aadhaarRows({ ...read, checksumValid: false }, emptyForm());
    assert.match(rows.find((r) => r.field === "aadhaarLast4").warning, /check digit/);
  });

  it("applies only the selected values, and keeps no full number", () => {
    const form = applyRead(emptyForm(), "aadhaar", { ...read, aadhaarNumber: "234123412346" }, { aadhaarLast4: "0123", name: "Asha Rao", address: "x" });
    assert.equal(form.identity.aadhaarLast4, "0123");
    assert.equal(form.identity.aadhaarSource, "secure-qr");
    assert.equal(form.personal.firstName, "Asha");
    assert.equal(form.personal.dateOfBirth, "", "not selected");
    assert.equal(form.contact.current.pin, "560001");
    assert.equal(JSON.stringify(form).includes("234123412346"), false);
  });
});

describe("PAN", () => {
  it("flags a non-individual PAN and applies father's name", () => {
    const read = { pan: "AAACR1234K", name: "ASHA RAO", fatherName: "MOHAN RAO", dob: "1994-02-14" };
    assert.ok(panRows(read, emptyForm()).find((r) => r.field === "panNumber").error);
    const form = applyRead(emptyForm(), "pan", read, { fatherName: "MOHAN RAO" });
    assert.equal(form.personal.fatherName, "MOHAN RAO");
    assert.equal(form.reads.pan.name, "ASHA RAO");
  });
});

describe("cheque", () => {
  const read = { holderName: "ASHA RAO", ifsc: "HDFC0001234", accountNumber: "50100123456789", micr: "560240005" };

  it("the account number must be typed again after applying", () => {
    const start = emptyForm();
    start.bank.confirmAccountNumber = "1";
    const form = applyRead(start, "cheque", read, { accountNumber: read.accountNumber, ifscCode: "hdfc0001234" });
    assert.equal(form.bank.accountNumber, "50100123456789");
    assert.equal(form.bank.confirmAccountNumber, "");
    assert.equal(form.bank.ifscCode, "HDFC0001234");
    assert.equal(chequeRows(read, emptyForm()).length, 4);
  });

  it("the stored read leaves out the account number", () => {
    assert.equal(storedRead("cheque", read).accountNumber, undefined);
  });

  it("MICR vs branch", () => {
    const form = emptyForm();
    form.bank.micr = "560240005";
    form.reads.branch = { micr: "560240005" };
    assert.equal(micrCheck(form).status, "match");
    form.reads.branch.micr = "560240006";
    assert.equal(micrCheck(form).status, "mismatch");
    form.reads.branch = null;
    assert.equal(micrCheck(form), null);
  });
});
