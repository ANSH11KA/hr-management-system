// Noisy OCR text: IDs split by spaces and with O/0, I/L/1, S/5, B/8 mixed
// up. The fixes apply only where the format needs a letter or a digit.
import { describe, test } from "node:test";
import assert from "node:assert/strict";

import { ID_SHAPES, findIds, repairId } from "../../client/src/modules/organization/utils/ocrIds.js";
import { extractCompanyFields, findCin, findLlpin, findPan, findTan } from "../../client/src/modules/organization/utils/companyOcrExtract.js";
import { extractDocumentFields, findGstin } from "../../client/src/modules/organization/utils/companyDocumentOcr.js";
import { gstinCheckChar } from "../src/modules/organization/utils/companyValidators.js";
import { renderScale } from "../../client/src/utils/ocr.js";

const GSTIN = (() => {
  const first14 = "27AAPCA1234F1Z";
  return first14 + gstinCheckChar(first14);
})();

describe("repairing one ID", () => {
  test("digits in letter positions and letters in digit positions", () => {
    assert.equal(repairId("AAPCA I234F", ID_SHAPES.PAN), "AAPCA1234F"); // I -> 1
    assert.equal(repairId("AAPC4 1234F", ID_SHAPES.PAN), "", "4 has no letter look-alike");
    assert.equal(repairId("8APCA12O4F", ID_SHAPES.PAN), "BAPCA1204F"); // 8 -> B, O -> 0
    assert.equal(repairId("MUMA 1Z345B", ID_SHAPES.TAN), "", "Z is not a digit look-alike");
    assert.equal(repairId("MUMAI2345B", ID_SHAPES.TAN), "MUMA12345B");
    assert.equal(repairId("5UMA12345B", ID_SHAPES.TAN), "SUMA12345B");
  });

  test("letters that are valid where they stand are left alone", () => {
    // O, I, S, B are letters in letter positions: unchanged.
    assert.equal(repairId("OISBB1234S", ID_SHAPES.PAN), "OISBB1234S");
    // 0, 1, 5, 8 are digits in digit positions: unchanged.
    assert.equal(repairId("ABCDE0158Z", ID_SHAPES.PAN), "ABCDE0158Z");
  });

  test("separators are restored, length must fit", () => {
    assert.equal(repairId("AAB 1234", ID_SHAPES.LLPIN), "AAB-1234");
    assert.equal(repairId("AAB-I234", ID_SHAPES.LLPIN), "AAB-1234");
    assert.equal(repairId("AAPCA1234FF", ID_SHAPES.PAN), "");
  });
});

describe("finding IDs in noisy text", () => {
  test("PAN with spaces and look-alikes, near its keyword", () => {
    assert.equal(findPan("Permanent Account Number (PAN): AAPC A 12З4F"), "", "Cyrillic З is not repaired");
    assert.equal(findPan("PAN of the company is AAPCA 1Z34F"), "", "Z is not a digit look-alike");
    assert.equal(findPan("pan: aapca l234f"), "AAPCA1234F"); // lower case, l -> 1
    assert.equal(findPan("PAN AAPCA I23 4F"), "AAPCA1234F");
    assert.equal(findPan("Director PAN ABCPD1234E ... PAN of the company: AAPCA1234F"), "ABCPD1234E");
  });

  test("TAN", () => {
    assert.equal(findTan("TAN: MUMA I2345 B"), "MUMA12345B");
    assert.equal(findTan("Tax Deduction and Collection Account Number MUMAl2345B"), "MUMA12345B");
  });

  test("CIN split by OCR and with O/0 and I/1 swapped", () => {
    assert.equal(findCin("CIN: U 72900 MH 2019 PTC 123456"), "U72900MH2019PTC123456");
    assert.equal(findCin("CIN U729OOMH2O19PTCI23456"), "U72900MH2019PTC123456");
    assert.equal(findCin("Corporate Identity Number L17110MH1973PLC0I9786"), "L17110MH1973PLC019786");
    // 0 in the state-code position is read as O ("M0" -> "MO" is still a
    // valid shape); the state code itself isn't checked here.
    assert.equal(findCin("U72900M02019PTC123456"), "U72900MO2019PTC123456");
  });

  test("a false merge can't hide the real ID", () => {
    // "SOLAR" could start a PAN-like run; the real PAN after it is still found.
    assert.equal(findPan("SOLAR ENERGY PAN AAPCA1234F"), "AAPCA1234F");
  });

  test("LLPIN needs its hyphen", () => {
    assert.equal(findLlpin("LLPIN: AAB - I234"), "AAB-1234");
    assert.equal(findLlpin("Ref ABC1234 only"), "");
  });

  test("GSTIN: look-alikes repaired, checksum-valid one preferred", () => {
    const noisy = `GSTIN ${GSTIN.slice(0, 2)}AAPCA I234F IZ${GSTIN[14]}`; // 1 read as I twice
    assert.equal(findGstin(noisy), GSTIN);
    assert.equal(findGstin(`27AAPCA1234F1Z0 and ${GSTIN}`), GSTIN);
  });

  test("Udyam and ESIC", () => {
    assert.equal(extractDocumentFields("Udyam Registration Number UDYAM-MH-I2-OO12345").number, "UDYAM-MH-12-0012345");
    assert.equal(
      extractDocumentFields("Employees' State Insurance Corporation code 31-00-I23456-000-1001").number,
      "31001234560001001"
    );
  });

  test("a full noisy certificate", () => {
    const text = `
      Certificate of Incorporation
      I hereby certify that ACME PRIVATE LIMITED is incorporated on 25/06/2019
      The Corporate Identity Number of the company is U 729OO MH 2O19 PTC I23456
      The Permanent Account Number (PAN) of the company is AAPC A1234 F
      The Tax Deduction and Collection Account Number (TAN) of the company is MUMA I2345 B`;
    const found = extractCompanyFields(text);
    assert.equal(found.cin, "U72900MH2019PTC123456");
    assert.equal(found.pan, "AAPCA1234F");
    assert.equal(found.tan, "MUMA12345B");
  });

  test("ordinary words don't turn into IDs", () => {
    const prose = "The board resolved to issue shares in Mumbai on Monday. Ref no 12 of 2020.";
    for (const shape of Object.values(ID_SHAPES)) assert.deepEqual(findIds(prose, shape), [], shape);
  });
});

describe("rendering scans for Tesseract", () => {
  test("300 DPI (scale 300/72), capped at 5000 px", () => {
    assert.equal(renderScale(595, 842).toFixed(4), (300 / 72).toFixed(4)); // A4 in PDF points
    assert.ok(renderScale(3000, 3000) * 3000 <= 5000);
  });
});
