// Run with `npm test` (node --test). Sample texts are made up, laid out the
// way OCR returns the real cards; no real person's data.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { gzipSync } from "node:zlib";

import { isValidAadhaar, verhoeffCheckDigit, verhoeffValid } from "./verhoeff.js";
import { decodeAadhaarQrText, decimalToBytes, isoFromDob, parseLegacyXmlQr } from "./aadhaarQr.js";
import { extractAadhaarFields, findAadhaarNumber } from "./aadhaarExtract.js";
import { extractPanFields, panError } from "./panExtract.js";
import { accountNumberError, extractChequeFields, findIfsc, ifscError, micrError } from "./chequeExtract.js";
import { compareDob, compareNames, identityCrossChecks } from "./nameMatch.js";

// A valid made-up Aadhaar number: 11 digits + Verhoeff check digit.
const BASE = "23456789012";
const VALID_AADHAAR = BASE + verhoeffCheckDigit(BASE);
const INVALID_AADHAAR = BASE + ((verhoeffCheckDigit(BASE) + 1) % 10);
const spaced = (digits) => digits.replace(/(\d{4})(?=\d)/g, "$1 ");

describe("Verhoeff", () => {
  it("accepts known-good numbers and rejects a changed digit", () => {
    assert.equal(verhoeffValid("2363"), true); // classic example: 236 + 3
    assert.equal(verhoeffValid("2364"), false);
    assert.equal(isValidAadhaar(VALID_AADHAAR), true);
    assert.equal(isValidAadhaar(INVALID_AADHAAR), false);
  });

  it("Aadhaar numbers can't start with 0 or 1", () => {
    const base = "12345678901";
    assert.equal(isValidAadhaar(base + verhoeffCheckDigit(base)), false);
  });
});

// Builds a Secure QR string the way UIDAI does: fields joined by byte 255,
// GZIP, then the bytes as one big decimal number.
const secureQr = (fields, { binaryTail = true } = {}) => {
  const parts = [];
  fields.forEach((field) => {
    parts.push(...Buffer.from(field, "utf8"), 255);
  });
  if (binaryTail) parts.push(255, 0, 255, 12, 34, 255, 255, 7); // photo/signature bytes, with 255s
  const zipped = gzipSync(Buffer.from(parts));
  return BigInt(`0x${zipped.toString("hex")}`).toString(10);
};

const V2_FIELDS = [
  "V2",
  "3",
  "123420190101123456789", // reference id: last 4 of Aadhaar + timestamp
  "Asha Rao",
  "14-02-1994",
  "F",
  "D/O Mohan Rao",
  "Bengaluru Urban",
  "Near Lake",
  "12",
  "Indiranagar",
  "560038",
  "Indiranagar",
  "Karnataka",
  "100 Feet Road",
  "Bengaluru North",
  "Bengaluru",
  "9876",
];

describe("Aadhaar Secure QR", () => {
  it("decimal -> bytes round-trips", () => {
    assert.deepEqual([...decimalToBytes("65535")], [255, 255]);
    assert.deepEqual([...decimalToBytes("256")], [1, 0]);
  });

  it("decodes a V2 Secure QR: last 4 from the reference id, never the full number", async () => {
    const result = await decodeAadhaarQrText(secureQr(V2_FIELDS));
    assert.equal(result.source, "secure-qr");
    assert.equal(result.version, "V2");
    assert.equal(result.aadhaarLast4, "1234");
    assert.equal(result.name, "Asha Rao");
    assert.equal(result.dob, "1994-02-14");
    assert.equal(result.gender, "Female");
    assert.equal(result.address.pin, "560038");
    assert.equal(result.address.state, "Karnataka");
    assert.doesNotMatch(JSON.stringify(result), /\d{12}/);
  });

  it("decodes a V1 Secure QR (no version field)", async () => {
    const result = await decodeAadhaarQrText(secureQr(V2_FIELDS.slice(1, 17)));
    assert.equal(result.version, "V1");
    assert.equal(result.aadhaarLast4, "1234");
    assert.equal(result.name, "Asha Rao");
  });

  it("returns null for other QR codes", async () => {
    assert.equal(await decodeAadhaarQrText("https://example.com"), null);
    assert.equal(await decodeAadhaarQrText("1".repeat(150)), null, "digits that aren't GZIP data");
  });

  it("old XML QR: keeps only the last 4 after the Verhoeff check", async () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?><PrintLetterBarcodeData uid="${VALID_AADHAAR}" name="Asha Rao" gender="F" yob="1994" co="D/O Mohan Rao" house="12" street="100 Feet Road" vtc="Bengaluru" dist="Bengaluru Urban" state="Karnataka" pc="560038" dob="14/02/1994"/>`;
    const result = await decodeAadhaarQrText(xml);
    assert.equal(result.aadhaarLast4, VALID_AADHAAR.slice(-4));
    assert.equal(result.checksumValid, true);
    assert.equal(result.dob, "1994-02-14");
    assert.doesNotMatch(JSON.stringify(result), new RegExp(VALID_AADHAAR));
    assert.equal(parseLegacyXmlQr(xml.replace(VALID_AADHAAR, INVALID_AADHAAR)).checksumValid, false);
  });

  it("parses dates in both orders and rejects impossible ones", () => {
    assert.equal(isoFromDob("01-12-1990"), "1990-12-01");
    assert.equal(isoFromDob("1990-12-01"), "1990-12-01");
    assert.equal(isoFromDob("31-02-1990"), "");
  });
});

describe("Aadhaar OCR (no QR)", () => {
  const card = `
    भारत सरकार
    GOVERNMENT OF INDIA
    आशा राव
    Asha Rao
    जन्म तिथि / DOB : 14/02/1994
    महिला / FEMALE
    ${spaced(VALID_AADHAAR)}
    मेरा आधार, मेरी पहचान
  `;

  it("reads name, DOB, gender and only the last 4 digits", () => {
    const result = extractAadhaarFields(card);
    assert.deepEqual(
      { last4: result.aadhaarLast4, valid: result.checksumValid, name: result.name, dob: result.dob, gender: result.gender },
      { last4: VALID_AADHAAR.slice(-4), valid: true, name: "Asha Rao", dob: "1994-02-14", gender: "Female" }
    );
    assert.doesNotMatch(JSON.stringify(result), new RegExp(VALID_AADHAAR));
  });

  it("a number failing the checksum is flagged, not trusted", () => {
    const result = findAadhaarNumber(`Aadhaar ${spaced(INVALID_AADHAAR)}`);
    assert.deepEqual(result, { aadhaarLast4: INVALID_AADHAAR.slice(-4), checksumValid: false, masked: false });
  });

  it("masked Aadhaar: last 4 digits, checksum not applicable", () => {
    assert.deepEqual(findAadhaarNumber("XXXX XXXX 4321"), { aadhaarLast4: "4321", checksumValid: null, masked: true });
  });

  it("repairs O/I misreads inside the number", () => {
    const misread = spaced(VALID_AADHAAR).replace(/0/g, "O");
    assert.equal(findAadhaarNumber(misread).checksumValid, true);
  });

  it("ignores a 16-digit VID", () => {
    assert.equal(findAadhaarNumber("VID : 9134 5678 9012 3456"), null);
  });

  it("year of birth only", () => {
    const result = extractAadhaarFields("Ravi Kumar\nYear of Birth : 1988\nMALE\nXXXX XXXX 5678");
    assert.equal(result.yearOfBirth, "1988");
    assert.equal(result.dob, "");
    assert.equal(result.name, "Ravi Kumar");
    assert.equal(result.gender, "Male");
  });
});

describe("PAN", () => {
  it("new layout: labelled lines", () => {
    const text = `
      आयकर विभाग INCOME TAX DEPARTMENT
      भारत सरकार GOVT. OF INDIA
      स्थायी लेखा संख्या कार्ड
      Permanent Account Number Card
      ABCPR1234K
      नाम / Name
      ASHA RAO
      पिता का नाम / Father's Name
      MOHAN RAO
      जन्म की तारीख / Date of Birth
      14/02/1994
    `;
    assert.deepEqual(extractPanFields(text), { pan: "ABCPR1234K", panError: "", panRepaired: false, name: "ASHA RAO", fatherName: "MOHAN RAO", dob: "1994-02-14" });
  });

  it("old layout: name, father's name, DOB under the heading", () => {
    const text = `
      INCOME TAX DEPARTMENT        GOVT. OF INDIA
      RAVI KUMAR
      SURESH KUMAR
      05/11/1988
      Permanent Account Number
      AKZPK 5678 Q
      Signature
    `;
    const result = extractPanFields(text);
    assert.equal(result.pan, "AKZPK5678Q");
    assert.equal(result.name, "RAVI KUMAR");
    assert.equal(result.fatherName, "SURESH KUMAR");
    assert.equal(result.dob, "1988-11-05");
  });

  it("repairs OCR slips in the PAN (O for 0 in the digits)", () => {
    assert.equal(extractPanFields("Permanent Account Number\nABCPR12O4K").pan, "ABCPR1204K");
  });

  it("format and the 4th letter P", () => {
    assert.equal(panError("ABCPR1234K"), "");
    assert.match(panError("ABCCR1234K"), /individual/);
    assert.match(panError("ABC1234"), /5 letters/);
    assert.match(extractPanFields("Permanent Account Number AAACR1234K").panError, /individual/);
  });
});

describe("Cancelled cheque", () => {
  const cheque = `
    HDFC BANK
    INDIRANAGAR BRANCH, BENGALURU 560038
    IFSC : HDFC0OO1234
    Pay ____________________ or Bearer
    Rupees __________________
    A/c No. 5010 0123 4567 89
    SB
    ASHA RAO
    Please sign above
    "123456" 560240005: 000123" 31
  `;

  it("reads holder name, IFSC, account number and MICR", () => {
    assert.deepEqual(extractChequeFields(cheque), {
      holderName: "ASHA RAO",
      ifsc: "HDFC0001234",
      accountNumber: "50100123456789",
      micr: "560240005",
    });
  });

  it("holder name above 'Authorised Signatory', without 'For'", () => {
    const corporate = "ICICI BANK\nIFSC ICIC0002345\nAccount No: 123456789012\nFor RAVI KUMAR\nAuthorised Signatory\nMICR 400229012";
    const result = extractChequeFields(corporate);
    assert.equal(result.holderName, "RAVI KUMAR");
    assert.equal(result.micr, "400229012");
    assert.equal(result.accountNumber, "123456789012");
  });

  it("IFSC: 5th character O read as 0; labelled one preferred", () => {
    assert.equal(findIfsc("SBIN O001234"), "SBIN0001234");
    assert.equal(findIfsc("ref ABCD0123456 IFSC Code: SBIN0005678"), "SBIN0005678");
  });

  it("validators", () => {
    assert.equal(ifscError("HDFC0001234"), "");
    assert.ok(ifscError("HDFC1001234"));
    assert.equal(micrError("560240005"), "");
    assert.ok(micrError("56024"));
    assert.equal(accountNumberError("50100123456789"), "");
    assert.ok(accountNumberError("1234"));
  });
});

describe("Name matching and cross-checks", () => {
  it("same name in any order and case, with titles", () => {
    assert.equal(compareNames("ASHA RAO", "Mrs. Asha Rao").status, "match");
    assert.equal(compareNames("Rao Asha", "Asha Rao").status, "match");
  });

  it("initials and middle names", () => {
    assert.equal(compareNames("R KUMAR", "Ravi Kumar").status, "match");
    assert.equal(compareNames("Ravi S Kumar", "Ravi Kumar").status, "match");
    assert.equal(compareNames("Ravi Suresh Kumar", "RAVI KUMAR").status, "match");
  });

  it("one OCR slip per word is tolerated", () => {
    assert.equal(compareNames("ASHA RAM", "Asha Rao").status, "mismatch", "3-letter words must match exactly");
    assert.equal(compareNames("ASHA RAOO", "Asha Rao").status, "match", "a slip in a 4+ letter word");
    assert.equal(compareNames("KRISHNAMURTHY", "KRISHNAMURTY").status, "match");
  });

  it("different people don't match", () => {
    assert.equal(compareNames("Asha Rao", "Ravi Kumar").status, "mismatch");
    assert.equal(compareNames("A K", "Ajay Kumar").status, "mismatch", "initials alone are not enough");
    assert.equal(compareNames("", "Ravi").status, "unknown");
  });

  it("dates of birth, including year only", () => {
    assert.equal(compareDob({ dob: "1994-02-14" }, { dob: "1994-02-14" }).status, "match");
    assert.equal(compareDob({ dob: "1994-02-14" }, { dob: "1994-02-15" }).status, "mismatch");
    assert.deepEqual(compareDob({ yearOfBirth: "1994" }, { dob: "1994-02-14" }), { status: "match", yearOnly: true });
    assert.equal(compareDob({}, { dob: "1994-02-14" }).status, "unknown");
  });

  it("builds the badges for what was read", () => {
    const checks = identityCrossChecks(
      { aadhaar: { name: "Asha Rao", dob: "1994-02-14" }, pan: { name: "ASHA RAO", dob: "1994-02-15" }, cheque: { holderName: "RAVI KUMAR" } },
      { firstName: "Asha", lastName: "Rao" }
    );
    assert.deepEqual(
      checks.map((check) => [check.id, check.status]),
      [
        ["aadhaar-pan-name", "match"],
        ["aadhaar-pan-dob", "mismatch"],
        ["cheque-employee-name", "mismatch"],
      ]
    );
    assert.deepEqual(identityCrossChecks({}, {}), []);
  });
});
