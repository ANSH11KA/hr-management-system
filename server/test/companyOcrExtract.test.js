import { test } from "node:test";
import assert from "node:assert/strict";

// The extractor lives in the client (it runs in the browser after OCR);
// it is plain JS, so it is tested here alongside the validators.
import {
  extractCompanyFields,
  findIncorporationDate,
  findLegalName,
  findPan,
} from "../../client/src/modules/organization/utils/companyOcrExtract.js";

const COI = `
GOVERNMENT OF INDIA
MINISTRY OF CORPORATE AFFAIRS
Central Registration Centre
Certificate of Incorporation
[Pursuant to sub-section (2) of section 7 of the Companies Act, 2013 (18 of 2013)]
I hereby certify that ACME TECHNOLOGIES PRIVATE LIMITED is incorporated on this
Twenty fifth day of June Two thousand nineteen under the Companies Act, 2013 (18 of 2013)
and that the company is limited by shares.
The Corporate Identity Number of the company is U72900MH2019PTC123456.
The Permanent Account Number (PAN) of the company is AAPCA1234F
The Tax Deduction and Collection Account Number (TAN) of the company is MUMA12345B
`;

test("reads the fields of an MCA certificate of incorporation", () => {
  assert.deepEqual(extractCompanyFields(COI), {
    cin: "U72900MH2019PTC123456",
    llpin: "",
    pan: "AAPCA1234F",
    tan: "MUMA12345B",
    repaired: { cin: false, llpin: false, pan: false, tan: false },
    legalName: "ACME TECHNOLOGIES PRIVATE LIMITED",
    incorporationDate: "2019-06-25",
    registeredAddress: "",
    missing: { incorporationDate: "", registeredAddress: "The registered office address isn't on this document." },
  });
});

test("tolerates spaces that OCR inserts inside a CIN", () => {
  assert.equal(extractCompanyFields("CIN: U 72900 MH 2019 PTC 123456").cin, "U72900MH2019PTC123456");
});

test("reads LLPIN near its keyword", () => {
  assert.equal(extractCompanyFields("Ref ABC-9999 ... LLPIN: AAB-1234").llpin, "AAB-1234");
});

test("prefers the PAN after the PAN keyword", () => {
  // A company's PAN (4th letter C) is preferred over a director's (P).
  assert.equal(findPan("Director PAN ABCPD1234E ... PAN of the company: AAPCA1234F"), "AAPCA1234F");
  assert.equal(findPan("Ref ZZZZZ9999Z. Permanent Account Number AAPCA1234F"), "AAPCA1234F");
});

test("dates in several formats, preferring one after 'incorporated'", () => {
  assert.equal(findIncorporationDate("Printed 01/01/2024. Date of incorporation: 15/08/2015"), "2015-08-15");
  assert.equal(findIncorporationDate("incorporated on 3rd March 2021"), "2021-03-03");
  assert.equal(findIncorporationDate("incorporated on March 3, 2021"), "2021-03-03");
  assert.equal(findIncorporationDate("incorporated on this First day of January Two thousand twenty"), "2020-01-01");
  assert.equal(findIncorporationDate("31/02/2020"), "");
});

test("legal name from a 'Name of the company' line", () => {
  assert.equal(findLegalName("Name of the Company: Bright Foods LLP  Date: 01/02/2020"), "Bright Foods LLP");
});

test("returns empty strings when nothing is found", () => {
  assert.deepEqual(extractCompanyFields("nothing useful here"), {
    cin: "",
    llpin: "",
    pan: "",
    tan: "",
    repaired: { cin: false, llpin: false, pan: false, tan: false },
    legalName: "",
    incorporationDate: "",
    registeredAddress: "",
    missing: {
      incorporationDate: "The date of incorporation isn't on this document.",
      registeredAddress: "The registered office address isn't on this document.",
    },
  });
});
