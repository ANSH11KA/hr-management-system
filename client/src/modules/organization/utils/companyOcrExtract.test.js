// Run with `npm test` (node --test). Pure functions only, no browser APIs.
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import {
  CIN_OWNERSHIP_TYPES,
  cinYear,
  entityTypeFromCin,
  extractCompanyFields,
  findRegisteredAddress,
  splitAddress,
} from "./companyOcrExtract.js";
import { ENTITY_TYPES } from "../config/companyOptions.js";

describe("entityTypeFromCin", () => {
  it("maps each supported ownership code", () => {
    assert.equal(entityTypeFromCin("U72900MH2019PTC123456"), "private_limited");
    assert.equal(entityTypeFromCin("L17110MH1973PLC019786"), "public_limited");
    assert.equal(entityTypeFromCin("U74999KA2020OPC134567"), "opc");
    assert.equal(entityTypeFromCin("U85300DL2015NPL281234"), "section8");
  });

  it("reads the 3 letters before the last 6 digits, not other letters", () => {
    // State code "PL" and a PTC ownership code: must still be private.
    assert.equal(entityTypeFromCin("U72900PL2019PTC123456"), "private_limited");
  });

  it("ignores case and whitespace", () => {
    assert.equal(entityTypeFromCin(" u72900mh2019ptc123456 "), "private_limited");
    assert.equal(entityTypeFromCin("U72900 MH 2019 PLC 123456"), "public_limited");
  });

  it("gives no suggestion for codes it doesn't map", () => {
    for (const cin of ["U72900MH2019FTC123456", "U72900DL2019GOI123456", "U72900MH2019SGC123456", "U72900MH2019FLC123456"]) {
      assert.equal(entityTypeFromCin(cin), "", cin);
    }
  });

  it("gives no suggestion for malformed or missing input", () => {
    for (const input of ["", null, undefined, "PTC", "U72900MH2019PTC12345", "X72900MH2019PTC123456", "AAB-1234"]) {
      assert.equal(entityTypeFromCin(input), "", String(input));
    }
  });

  it("maps only to entity types the app offers", () => {
    const values = new Set(ENTITY_TYPES.map((type) => type.value));
    for (const type of Object.values(CIN_OWNERSHIP_TYPES)) assert.ok(values.has(type), type);
  });
});

describe("cinYear", () => {
  it("reads the 4 digits after the state code", () => {
    assert.equal(cinYear("U72900MH2019PTC123456"), 2019);
    assert.equal(cinYear("L17110MH1973PLC019786"), 1973);
  });

  it("returns null without a valid CIN", () => {
    assert.equal(cinYear(""), null);
    assert.equal(cinYear("AAB-1234"), null);
  });
});

describe("registered address", () => {
  const certificate = `
    I hereby certify that ACME SOFTWARE PRIVATE LIMITED is incorporated on this
    Twenty fifth day of June Two thousand nineteen under the Companies Act, 2013.
    The Corporate Identity Number of the company is U72900MH2019PTC123456.
    Mailing Address as per record available in Registrar of Companies office:
    ACME SOFTWARE PRIVATE LIMITED
    Plot 5, MIDC Road, Andheri East, Mumbai, Maharashtra, India - 400093
    Note: This certificate is generated electronically.`;

  it("finds the MCA mailing address without the company name", () => {
    assert.equal(
      findRegisteredAddress(certificate),
      "Plot 5, MIDC Road, Andheri East, Mumbai, Maharashtra, India - 400093"
    );
  });

  it("returns nothing when there is no PIN code", () => {
    assert.equal(findRegisteredAddress("Registered office: Somewhere in Mumbai, Maharashtra"), "");
  });

  it("splits into lines and PIN", () => {
    assert.deepEqual(splitAddress("Plot 5, MIDC Road, Andheri East, Mumbai, Maharashtra, India - 400093"), {
      line1: "Plot 5, MIDC Road, Andheri East, Mumbai, Maharashtra",
      line2: "",
      pin: "400093",
    });
  });

  it("is part of extractCompanyFields", () => {
    const found = extractCompanyFields(certificate);
    assert.equal(found.cin, "U72900MH2019PTC123456");
    assert.equal(found.legalName, "ACME SOFTWARE PRIVATE LIMITED");
    assert.equal(found.incorporationDate, "2019-06-25");
    assert.match(found.registeredAddress, /400093$/);
  });
});
