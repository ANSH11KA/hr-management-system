// Final fixes: maker-checker on verification, uploader can't review,
// document OCR suggestions, expiry notifications. No database access.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";

process.env.COMPANY_DATA_KEY = crypto.randomBytes(32).toString("base64");

const { assertCanVerify, MAKER_CHECKER_MESSAGE } = await import(
  "../src/modules/organization/services/companyBankService.js"
);
const { assertCanReviewDocument } = await import("../src/modules/organization/services/companyDocumentService.js");
const { buildExpiryNotifications, reminderLink } = await import(
  "../src/modules/organization/services/companyExpiryReminders.js"
);
const { default: Notification } = await import("../src/modules/notifications/models/Notification.js");
const { extractDocumentFields, suggestCategory, findGstin } = await import(
  "../../client/src/modules/organization/utils/companyDocumentOcr.js"
);
const { findIncorporationDate } = await import("../../client/src/modules/organization/utils/companyOcrExtract.js");

const maker = "64b000000000000000000001";
const checker = "64b000000000000000000002";

describe("bank verification maker-checker", () => {
  const approved = { approvedAt: new Date(), requestedBy: maker, approvalStatus: "approved" };

  test("the submitter of the last change can't mark it verified or failed", () => {
    assert.throws(
      () => assertCanVerify(approved, maker),
      (error) => error.statusCode === 403 && error.message === MAKER_CHECKER_MESSAGE
    );
    assert.throws(() => assertCanVerify({ ...approved, requestedBy: { _id: maker, name: "M" } }, maker), /someone else/);
  });

  test("someone else can", () => {
    assert.doesNotThrow(() => assertCanVerify(approved, checker));
  });

  test("unapproved accounts can't be verified", () => {
    assert.throws(() => assertCanVerify({ requestedBy: maker }, checker), (error) => error.statusCode === 409);
  });
});

describe("document review", () => {
  test("the uploader can't verify or reject", () => {
    assert.throws(() => assertCanReviewDocument({ uploadedBy: maker }, maker), (error) => error.statusCode === 403);
    assert.throws(() => assertCanReviewDocument({ uploadedBy: { _id: maker } }, maker), (error) => error.statusCode === 403);
  });

  test("another user can, and documents without an uploader are reviewable", () => {
    assert.doesNotThrow(() => assertCanReviewDocument({ uploadedBy: maker }, checker));
    assert.doesNotThrow(() => assertCanReviewDocument({ uploadedBy: null }, checker));
  });
});

describe("expiry notifications", () => {
  const reminder = {
    company: "64b0000000000000000000aa",
    companyName: "Acme",
    entity: "signatory",
    entityId: "64b0000000000000000000bb",
    label: "DSC of Asha Rao",
    expiryDate: "2026-12-20",
    daysLeft: 15,
    threshold: 15,
    message: "Acme: DSC of Asha Rao expires in 15 days (20/12/2026).",
  };

  test("links to the section that fixes it", () => {
    assert.equal(reminderLink(reminder), "/organization/company/64b0000000000000000000aa/signatories");
    assert.equal(reminderLink({ ...reminder, entity: "registration" }).endsWith("/tax"), true);
    assert.equal(reminderLink({ ...reminder, entity: "document" }).endsWith("/documents"), true);
  });

  test("one notification per recipient, valid against the model", () => {
    const docs = buildExpiryNotifications([reminder], [maker, checker]);
    assert.equal(docs.length, 2);
    assert.deepEqual(docs.map((doc) => doc.recipient), [maker, checker]);
    for (const doc of docs) {
      assert.equal(doc.type, "COMPANY_EXPIRY");
      assert.equal(new Notification(doc).validateSync(), undefined);
    }
  });

  test("late-arrival notifications still require their details", () => {
    const error = new Notification({ type: "LATE_ARRIVAL", title: "Late", message: "Late" }).validateSync();
    assert.ok(error?.errors.employee);
    assert.ok(error?.errors.attendance);
  });

  test("the late-arrival unique index only covers late arrivals", () => {
    const index = Notification.schema.indexes().find(([, options]) => options.name === "unique_late_arrival_notification_v2");
    assert.deepEqual(index[1].partialFilterExpression, { type: "LATE_ARRIVAL" });
  });
});

describe("document OCR suggestions", () => {
  test("GST certificate (REG-06)", () => {
    const text = `Government of India
      Form GST REG-06 [See Rule 10(1)] Registration Certificate
      Registration Number : 27AAPFU0939F1ZV
      Date of Liability 01/07/2017
      Date of Validity From 01/07/2017 To NA
      Date of issue of Certificate 15/09/2017`;
    const fields = extractDocumentFields(text);
    assert.equal(fields.category, "gst_certificate");
    assert.equal(fields.number, "27AAPFU0939F1ZV");
    assert.equal(fields.issuedOn, "2017-09-15");
    assert.equal(fields.expiresOn, "");
  });

  test("Shops & Establishment licence with validity", () => {
    const text = `FORM - C  Maharashtra Shops and Establishments (Regulation of Employment) Act
      Registration No.: 890123456/ME Ward/COMMERCIAL II
      Date of Registration: 12-04-2022   Valid upto 11-04-2027`;
    const fields = extractDocumentFields(text);
    assert.equal(fields.category, "shops_establishment");
    assert.equal(fields.number, "890123456/ME");
    assert.equal(fields.issuedOn, "2022-04-12");
    assert.equal(fields.expiresOn, "2027-04-11");
  });

  test("Certificate of Incorporation uses the incorporation date as issue date", () => {
    const text = `Certificate of Incorporation
      I hereby certify that ACME TECHNOLOGIES PRIVATE LIMITED is incorporated on this
      Twenty fifth day of June Two thousand nineteen under the Companies Act, 2013
      The Corporate Identity Number of the company is U72900MH2019PTC123456.`;
    const fields = extractDocumentFields(text);
    assert.equal(fields.category, "certificate_of_incorporation");
    assert.equal(fields.number, "U72900MH2019PTC123456");
    assert.equal(fields.issuedOn, "2019-06-25");
    assert.equal(findIncorporationDate(text), "2019-06-25", "existing extractor unchanged");
  });

  test("Udyam, PAN and unknown text", () => {
    assert.equal(extractDocumentFields("UDYAM REGISTRATION CERTIFICATE UDYAM-MH-12-0012345").number, "UDYAM-MH-12-0012345");
    const pan = extractDocumentFields("INCOME TAX DEPARTMENT Permanent Account Number AAPCA1234F");
    assert.equal(pan.category, "pan_card");
    assert.equal(pan.number, "AAPCA1234F");
    assert.deepEqual(extractDocumentFields("hello world"), { category: "", number: "", numberRepaired: false, issuedOn: "", expiresOn: "" });
    // A number that only fits after a look-alike repair is flagged.
    assert.equal(pan.numberRepaired, false);
    assert.equal(extractDocumentFields("INCOME TAX DEPARTMENT Permanent Account Number AAPC7 1234F").numberRepaired, true);
    assert.equal(suggestCategory("Memorandum of Association of Acme"), "moa");
  });

  test("an expiry before the issue date is dropped", () => {
    const fields = extractDocumentFields("Licence No: AB12345 Date of issue 10/05/2024 Valid till 01/01/2020");
    assert.equal(fields.issuedOn, "2024-05-10");
    assert.equal(fields.expiresOn, "");
  });

  test("GSTIN with a broken checksum loses to a valid one", () => {
    assert.equal(findGstin("27AAPFU0939F1ZX and 27AAPFU0939F1ZV"), "27AAPFU0939F1ZV");
  });
});
