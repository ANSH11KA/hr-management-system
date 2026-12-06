// Certificate texts in the formats MCA issues, as a PDF's text layer or
// OCR gives them. The wording and layout are real; names, numbers and
// addresses are made up.
import { describe, test } from "node:test";
import assert from "node:assert/strict";

const {
  extractCompanyFields,
  findIncorporationDate,
  findRegisteredAddress,
  isChangeOfNameCertificate,
} = await import("../../client/src/modules/organization/utils/companyOcrExtract.js");
const { isoToText, maskDateText, textToIso } = await import("../../client/src/components/form/dateText.js");

// INC-11 (Companies Act 2013), as OCR reads it: line breaks mid-sentence.
const INC_11 = `
GOVERNMENT OF INDIA
MINISTRY OF CORPORATE AFFAIRS
Central Registration Centre
Certificate of Incorporation
[Pursuant to sub-section (2) of section 7 and sub-section (1) of section 8 of the Companies Act, 2013 (18 of 2013) and rule 18 of the Companies (Incorporation) Rules, 2014]
I hereby certify that SAMPLE HOSPITALITY PRIVATE LIMITED is incorporated on this
Twenty-fifth day of June, Two thousand nineteen under the Companies Act, 2013 (18 of 2013)
and that the company is limited by shares.
The Corporate Identity Number of the company is U55101UP2019PTC118000.
The Permanent Account Number (PAN) of the company is AAZCS1234Q
The Tax Deduction and Collection Account Number (TAN) of the company is LKNS12345C
Given under my hand at Manesar this Twenty-sixth day of June Two thousand nineteen.
DS MINISTRY OF CORPORATE AFFAIRS 1
Digitally signed by DS MINISTRY OF CORPORATE AFFAIRS 1
Date: 2019.06.26 10:45:12 IST
Mailing Address as per record available in Registrar of Companies office:
SAMPLE HOSPITALITY PRIVATE LIMITED
12, Park Road, Hazratganj, Lucknow, Lucknow, Uttar Pradesh, India, 226001
`;

// Certificate pursuant to change of name: the PDF text layer prints the
// labels at the top and the values at the bottom, after the Registrar's
// own address and the signature block.
const CHANGE_OF_NAME = `
Certificate of Incorporation pursuant to change of name
[Pursuant to rule 29 of the Companies (Incorporation) Rules, 2014]
GOVERNMENT OF INDIA
MINISTRY OF CORPORATE AFFAIRS
Registrar of Companies
Mailing Address as per record available in Registrar of Companies office :
Corporate Identification Number (CIN):
Office of the Registrar of Companies
I hereby certify that the name of the company has been changed from SAMPLE REALTY PRIVATE LIMITED
to SAMPLE HOMES PRIVATE LIMITED with effect from the date of this certificate and that the company is limited by
shares.
Company was originally incorporated with the name SAMPLE REALTY PRIVATE LIMITED.
Given under my hand at Kanpur this Tenth day of February two thousand twenty.
DS MINISTRY
OF CORPORATE
AFFAIRS(1)
Digitally signed by DS MINISTRY OF CORPORATE
AFFAIRS(1)
DN: c=IN, o=MINISTRY OF CORPORATE AFFAIRS,
postalCode=208001, st=UTTAR PRADESH, street=KANPUR
Reason: I attest to the accuracy and integrity of this document
Date: 2020.02.10 11:11:49 +05'30'
Westcott Building, The Mall,, Kanpur, Uttar Pradesh, India, 208001
RoC - Kanpur
SAMPLE HOMES PRIVATE LIMITED
B-12, Green Park, Plot No.8, Sector 1,, Greater Noida West, Gautam Buddha Nagar,
Uttar Pradesh, India, 201306
U70102UP2012PTC050000
`;

// Companies Act 1956 certificate: "is this day incorporated", dated at
// the bottom.
const ACT_1956 = `
Certificate of Incorporation
I hereby certify that OLD SAMPLE TRADERS LIMITED is this day incorporated under the Companies Act, 1956
(No. 1 of 1956) and that the company is limited by shares.
Given under my hand at New Delhi this Fifth day of March One thousand nine hundred and ninety nine.
`;

describe("date of incorporation", () => {
  test("MCA wording with hyphen and comma; the signature date is ignored", () => {
    assert.equal(findIncorporationDate(INC_11), "2019-06-25");
  });

  test("the plain MCA sentence", () => {
    assert.equal(
      findIncorporationDate("I hereby certify that X PRIVATE LIMITED is incorporated on this Twenty fifth day of June Two thousand nineteen under the Companies Act"),
      "2019-06-25"
    );
  });

  test("two-word days and years from 2000 to 2099", () => {
    const at = (words) => findIncorporationDate(`incorporated on this ${words}`);
    assert.equal(at("Thirty-first day of December Two thousand twenty three"), "2023-12-31");
    assert.equal(at("First day of April Two thousand and five"), "2005-04-01");
    assert.equal(at("Tenth day of February two thousand twenty"), "2020-02-10");
  });

  test("numeric and named dates near the incorporation words", () => {
    assert.equal(findIncorporationDate("Date of Incorporation: 25/06/2019"), "2019-06-25");
    assert.equal(findIncorporationDate("Date of incorporation 25-Jun-2019"), "2019-06-25");
    assert.equal(findIncorporationDate("Incorporated on 2019-06-25 at Delhi"), "2019-06-25");
    assert.equal(findIncorporationDate("Incorporated on 25 June 2019"), "2019-06-25");
  });

  test("Companies Act 1956: the date of issue", () => {
    assert.equal(findIncorporationDate(ACT_1956), "1999-03-05");
  });

  test("a change-of-name certificate has no date of incorporation", () => {
    assert.equal(findIncorporationDate(CHANGE_OF_NAME), "");
    assert.ok(isChangeOfNameCertificate(CHANGE_OF_NAME));
    assert.match(extractCompanyFields(CHANGE_OF_NAME).missing.incorporationDate, /change of name/);
  });

  test("dates not about incorporation are ignored", () => {
    assert.equal(findIncorporationDate("Invoice date 12/03/2021. Companies Act, 2013."), "");
  });
});

describe("registered office address", () => {
  test("INC-11: after the mailing-address label, without the company name", () => {
    assert.equal(findRegisteredAddress(INC_11), "12, Park Road, Hazratganj, Lucknow, Lucknow, Uttar Pradesh, India, 226001");
  });

  test("change of name: labels and values apart; not the Registrar's address", () => {
    const found = extractCompanyFields(CHANGE_OF_NAME);
    assert.equal(found.legalName, "SAMPLE HOMES PRIVATE LIMITED");
    assert.equal(found.cin, "U70102UP2012PTC050000");
    assert.equal(found.registeredAddress, "B-12, Green Park, Plot No.8, Sector 1, Greater Noida West, Gautam Buddha Nagar, Uttar Pradesh, India, 201306");
    assert.equal(found.missing.registeredAddress, "");
  });

  test("not on the document: a reason instead of a blank", () => {
    const found = extractCompanyFields(ACT_1956);
    assert.equal(found.registeredAddress, "");
    assert.equal(found.missing.registeredAddress, "The registered office address isn't on this document.");
  });
});

describe("date field text (DD/MM/YYYY)", () => {
  test("ISO to text and back", () => {
    assert.equal(isoToText("2019-06-25"), "25/06/2019");
    assert.equal(textToIso("25/06/2019"), "2019-06-25");
    assert.equal(textToIso(""), "");
  });

  test("slashes are added while typing; letters are dropped", () => {
    assert.equal(maskDateText("2"), "2");
    assert.equal(maskDateText("2506"), "25/06");
    assert.equal(maskDateText("25062019"), "25/06/2019");
    assert.equal(maskDateText("25/06/2019999"), "25/06/2019");
    assert.equal(maskDateText("25a06"), "25/06");
  });

  test("incomplete or impossible dates are passed on as typed", () => {
    assert.equal(textToIso("25/06/20"), "25/06/20");
    assert.equal(textToIso("31/02/2020"), "31/02/2020");
  });
});
