import { describe, test } from "node:test";
import assert from "node:assert/strict";

import { bankForIfsc, findBank, gstinForState, gstinOptions, ifscBankError, onlyGstin, purposeOptions, purposesOf } from "./bankRules.js";

const banks = [
  { name: "HDFC Bank", codes: ["HDFC"] },
  { name: "State Bank of India", codes: ["SBIN"] },
  { name: "Akhand Anand Co.op Bank", codes: ["AACX"] },
];

describe("banks", () => {
  test("find by name, any case", () => {
    assert.equal(findBank(banks, "hdfc bank").name, "HDFC Bank");
    assert.equal(findBank(banks, "HDFC"), null);
  });

  test("the IFSC must start with the bank's code", () => {
    assert.equal(ifscBankError(banks, "HDFC Bank", "HDFC0001234"), "");
    assert.equal(ifscBankError(banks, "HDFC Bank", "SBIN0001234"), "This IFSC belongs to State Bank of India, not HDFC Bank.");
    assert.equal(ifscBankError(banks, "HDFC Bank", "ABCD0001234"), "This IFSC's first 4 letters don't match HDFC Bank.");
    assert.equal(ifscBankError(banks, "HDFC Bank", "SBI"), "", "not complete yet");
    assert.equal(ifscBankError(banks, "Akhand Anand Co.op Bank", "HDFC0CAAC12"), "", "sub-member: the server confirms");
  });

  test("the bank an IFSC belongs to", () => {
    assert.equal(bankForIfsc(banks, "sbin0001234").name, "State Bank of India");
    assert.equal(bankForIfsc(banks, "ZZZZ0001234"), null);
  });
});

describe("purposes", () => {
  test("defaults, then the company's list; disabled ones only where already chosen", () => {
    assert.equal(purposesOf({}).length, 5);
    const company = { bankAccountPurposes: [{ key: "salary", label: "Payroll", active: true }, { key: "tax", label: "Tax", active: false }] };
    assert.deepEqual(purposeOptions(company), [{ value: "salary", label: "Payroll" }]);
    assert.deepEqual(purposeOptions(company, ["tax"]), [
      { value: "salary", label: "Payroll" },
      { value: "tax", label: "Tax (disabled)" },
    ]);
  });
});

describe("GSTIN", () => {
  const gstins = [
    { _id: "g1", number: "27AAPCN1234F1Z5", state: "Maharashtra" },
    { _id: "g2", number: "29AAPCN1234F1Z1", state: "Karnataka" },
  ];

  test("an address gets the GSTIN of its state, if exactly one", () => {
    assert.equal(gstinForState(gstins, "maharashtra"), "g1");
    assert.equal(gstinForState(gstins, "Goa"), "");
    assert.equal(gstinForState(gstins, ""), "");
    assert.equal(gstinForState([...gstins, { _id: "g3", number: "27X", state: "Maharashtra" }], "Maharashtra"), "", "two in one state: HR picks");
  });

  test("a bank account gets the only GSTIN automatically", () => {
    assert.equal(onlyGstin([gstins[0]]), "g1");
    assert.equal(onlyGstin(gstins), "");
    assert.equal(onlyGstin([]), "");
  });

  test("options show the number and state", () => {
    assert.deepEqual(gstinOptions([gstins[0]]), [{ value: "g1", label: "27AAPCN1234F1Z5 · Maharashtra" }]);
  });
});
