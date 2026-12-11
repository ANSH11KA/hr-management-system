// Noisy OCR text: IDs split by spaces and with O/0, I/L/1, S/5, B/8 mixed
// up. The fixes apply only where the format needs a letter or a digit.
import { describe, test } from "node:test";
import assert from "node:assert/strict";

import { ID_SHAPES, findIds, repairId } from "../../client/src/modules/organization/utils/ocrIds.js";
import { extractCompanyFields, findCin, findLlpin, findPan, findTan } from "../../client/src/modules/organization/utils/companyOcrExtract.js";
import { extractDocumentFields, findGstin } from "../../client/src/modules/organization/utils/companyDocumentOcr.js";
import { gstinCheckChar } from "../src/modules/organization/utils/companyValidators.js";
import { hasReadableText, imageScale, ocrAssetUrls, ocrErrorMessage, renderScale, toGreyscale } from "../../client/src/utils/ocr.js";
import { findPanNumber, extractPanFields } from "../../client/src/modules/employees/ocr/panExtract.js";

const GSTIN = (() => {
  const first14 = "27AAPCA1234F1Z";
  return first14 + gstinCheckChar(first14);
})();

describe("repairing one ID", () => {
  test("digits in letter positions and letters in digit positions", () => {
    assert.equal(repairId("AAPCA I234F", ID_SHAPES.PAN), "AAPCA1234F"); // I -> 1
    assert.equal(repairId("AAPC4 1234F", ID_SHAPES.PAN), "", "4 has no letter look-alike");
    assert.equal(repairId("8APCA12O4F", ID_SHAPES.PAN), "BAPCA1204F"); // 8 -> B, O -> 0
    assert.equal(repairId("MUMA 1Z345B", ID_SHAPES.TAN), "MUMA12345B", "Z in a digit place is 2");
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
    assert.equal(findPan("PAN of the company is AAPCA 1Z34F"), "AAPCA1234F", "Z in a digit place is 2");
    assert.equal(findPan("pan: aapca l234f"), "AAPCA1234F"); // lower case, l -> 1
    assert.equal(findPan("PAN AAPCA I23 4F"), "AAPCA1234F");
    assert.equal(findPan("Director PAN ABCPD1234E ... PAN of the company: AAPCA1234F"), "AAPCA1234F", "company PAN preferred");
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

describe("Z look-alikes, repaired flag and PAN rules", () => {
  test("7 and 2 in a letter place become Z, only when the shape then fits", () => {
    assert.equal(repairId("AAPC7 1234F", ID_SHAPES.PAN), "AAPCZ1234F");
    assert.equal(repairId("AAPC2 1234F", ID_SHAPES.PAN), "AAPCZ1234F");
    assert.equal(repairId("AAPCZ 12347", ID_SHAPES.PAN), "AAPCZ1234Z");
    assert.equal(repairId("AAPCZ 1234", ID_SHAPES.PAN), "", "too short even after repair");
    // GSTIN: the literal Z (14th) read as 2 or 7.
    assert.equal(repairId("27AAPCA1234F125", ID_SHAPES.GSTIN), "27AAPCA1234F1Z5");
    assert.equal(repairId("27AAPCA1234F175", ID_SHAPES.GSTIN), "27AAPCA1234F1Z5");
  });

  test("candidates say whether a character was repaired", () => {
    assert.equal(findIds("PAN AAPCA1234F", ID_SHAPES.PAN)[0].repaired, false);
    assert.equal(findIds("PAN AAPC7 1234F", ID_SHAPES.PAN)[0].repaired, true);
    assert.equal(findIds("PAN AAPCA 1234F", ID_SHAPES.PAN)[0].repaired, false, "a space alone is not a repair");
    assert.deepEqual(extractCompanyFields("PAN: AAPC7 1234F\nTAN: MUMA12345B").repaired, { cin: false, llpin: false, pan: true, tan: false });
  });

  test("never a PAN from the TAN's line", () => {
    // The scanned-PDF case: a TAN misread with I for 1 also fits the PAN shape.
    assert.equal(findPan("TAN: BLRSI2345A"), "");
    assert.equal(findPan("Tax Deduction and Collection Account Number BLRSI2345A"), "");
    assert.equal(findPan("TAN: BLRSI2345A\nPAN: AAPCA1234F"), "AAPCA1234F");
    assert.equal(findPan("PAN AAPCA1234F TAN BLRSI2345A"), "AAPCA1234F");
    assert.equal(findPan("TAN BLRSI2345A PAN AAPCA1234F"), "AAPCA1234F");
  });

  test("no fallback to another ID; PAN keyword is a whole word", () => {
    // A PAN-shaped value that is also read as a TAN at the same place, with
    // no PAN keyword: left empty.
    assert.equal(findPan("Reference ABCDS2345F"), "");
    // "COMPANY" contains "PAN": not a keyword.
    assert.equal(findPan("COMPANY ABCDS2345F"), "");
    // A PAN-shaped value that can't be a TAN, with no keyword: still offered.
    assert.equal(findPan("Reference AAPCA1234F"), "AAPCA1234F");
  });

  test("a company prefers 4th letter C, a person 4th letter P", () => {
    assert.equal(findPan("PAN AABPD1234E PAN AAPCA1234F"), "AAPCA1234F");
    assert.equal(findPanNumber("PAN AAPCA1234F PAN ABCPD1234E"), "ABCPD1234E");
    assert.equal(extractPanFields("Permanent Account Number\nABCP7 1234E").panRepaired, true);
  });
});

describe("rendering scans for Tesseract", () => {
  test("300 DPI (scale 300/72), capped at 5000 px", () => {
    assert.equal(renderScale(595, 842).toFixed(4), (300 / 72).toFixed(4)); // A4 in PDF points
    assert.ok(renderScale(3000, 3000) * 3000 <= 5000);
  });
});

describe("reading in the browser: helpers", () => {
  test("small images are enlarged up to 3x towards a 2500px long side, never past 5000", () => {
    assert.equal(imageScale(800, 500), 3, "capped at 3x");
    assert.equal(imageScale(1250, 800), 2);
    assert.equal(imageScale(3000, 2000), 1, "large images are not shrunk or enlarged");
    assert.equal(imageScale(6000, 100), 5000 / 6000, "huge images are capped at 5000px");
  });

  test("greyscale uses luminance", () => {
    const pixels = toGreyscale(new Uint8ClampedArray([255, 0, 0, 255, 0, 0, 255, 255]));
    assert.deepEqual([...pixels], [76, 76, 76, 255, 29, 29, 29, 255]);
  });

  test("a message per failure kind; unknown errors get the general one", () => {
    assert.match(ocrErrorMessage({ kind: "load" }), /reader couldn't load/);
    assert.match(ocrErrorMessage({ kind: "empty" }), /No text could be read/);
    assert.match(ocrErrorMessage({ kind: "timeout" }), /longer than a minute/);
    assert.match(ocrErrorMessage(new Error("x")), /couldn't be read/);
    assert.equal(hasReadableText(" .. | "), false);
    assert.equal(hasReadableText("PAN"), true);
  });

  test("the reader files come from our own site, by installed version", () => {
    const urls = ocrAssetUrls({ worker: "tesseract-7.0.0", core: "tesseract-core-7.0.0", lang: "eng-1.0.0" }, "/", "https://hr.example.test/org/company");
    assert.deepEqual(urls, {
      workerPath: "https://hr.example.test/ocr/tesseract-7.0.0/worker.min.js",
      corePath: "https://hr.example.test/ocr/tesseract-core-7.0.0/",
      langPath: "https://hr.example.test/ocr/eng-1.0.0",
    });
  });
});
