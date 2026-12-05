// Pure tests for step 4, sections 06-09 and the expiry reminder job.
// Nothing here connects to MongoDB.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";

process.env.COMPANY_DATA_KEY = crypto.randomBytes(32).toString("base64");

const { daysUntil, expiryState, documentDisplayStatus, dueReminderThreshold } = await import(
  "../src/modules/organization/utils/companyExpiry.js"
);
const { planReminders } = await import("../src/modules/organization/services/companyExpiryReminders.js");
const { normaliseSettings, financialYearEndMonth } = await import(
  "../src/modules/organization/services/companySectionsService.js"
);
const { validateEmail, validateMobile, validatePhone, validateWebsite, validateSignatoryPan } = await import(
  "../src/modules/organization/utils/companyValidators.js"
);
const { computeProfileStatus } = await import("../src/modules/organization/services/companyProfileStatus.js");
const { publicDocument } = await import("../src/modules/organization/services/companyDocumentService.js");

describe("expiry helpers", () => {
  test("days until and states", () => {
    assert.equal(daysUntil("2026-12-31", "2026-12-01"), 30);
    assert.equal(daysUntil("2026-11-30", "2026-12-01"), -1);
    assert.equal(daysUntil("", "2026-12-01"), null);
    assert.equal(expiryState("2026-12-31", "2026-12-01"), "expiring");
    assert.equal(expiryState("2027-01-01", "2026-12-01"), "valid");
    assert.equal(expiryState("2026-11-30", "2026-12-01"), "expired");
    assert.equal(expiryState("2026-12-01", "2026-12-01"), "expiring", "expiring on the day itself");
  });

  test("document status: expiry overrides review status, rejection wins", () => {
    const today = "2026-12-01";
    assert.equal(documentDisplayStatus({ status: "verified", expiresOn: "2026-12-10" }, today), "expiring");
    assert.equal(documentDisplayStatus({ status: "verified", expiresOn: "2026-11-01" }, today), "expired");
    assert.equal(documentDisplayStatus({ status: "verified", expiresOn: "2027-06-01" }, today), "verified");
    assert.equal(documentDisplayStatus({ status: "pending", expiresOn: "" }, today), "pending");
    assert.equal(documentDisplayStatus({ status: "rejected", expiresOn: "2026-11-01" }, today), "rejected");
  });

  test("document shape flags unlinked section uploads only", () => {
    const base = { _id: "d", status: "pending", file: { originalName: "a.pdf" } };
    assert.equal(publicDocument({ ...base, source: "section" }, { linked: false }).notLinked, true);
    assert.equal(publicDocument({ ...base }, { linked: false }).notLinked, true, "step 3 uploads have no source");
    assert.equal(publicDocument({ ...base, source: "library" }, { linked: false }).notLinked, false);
    assert.equal(publicDocument({ ...base, source: "section" }, { linked: true }).notLinked, false);
    assert.equal(publicDocument({ ...base, file: { ...base.file, storedName: "x" } }).file.storedName, undefined);
  });
});

describe("expiry reminders (30/15/7)", () => {
  test("due threshold", () => {
    assert.equal(dueReminderThreshold(31, []), null);
    assert.equal(dueReminderThreshold(30, []), 30);
    assert.equal(dueReminderThreshold(20, [30]), null);
    assert.equal(dueReminderThreshold(15, [30]), 15);
    assert.equal(dueReminderThreshold(7, [30, 15]), 7);
    assert.equal(dueReminderThreshold(3, [30, 15, 7]), null);
    assert.equal(dueReminderThreshold(-1, []), null, "nothing after expiry");
  });

  test("a missed run sends one reminder, not several", () => {
    assert.equal(dueReminderThreshold(6, []), 7);
    assert.equal(dueReminderThreshold(14, []), 15);
  });

  test("simulated 40 days sends exactly 30, 15 and 7", () => {
    const item = { company: "c", companyName: "Acme", entity: "signatory", entityId: "s1", label: "DSC of A", expiryDate: "2027-01-10" };
    const sent = new Map();
    const sentOn = [];
    for (let offset = 40; offset >= -2; offset -= 1) {
      const day = new Date(Date.UTC(2027, 0, 10 - offset)).toISOString().slice(0, 10);
      for (const reminder of planReminders([item], sent, day)) {
        const key = `${item.entity}:${item.entityId}:${item.expiryDate}`;
        sent.set(key, [...(sent.get(key) || []), reminder.threshold]);
        sentOn.push([reminder.threshold, reminder.daysLeft]);
      }
    }
    assert.deepEqual(sentOn, [[30, 30], [15, 15], [7, 7]]);
  });

  test("a renewed expiry date starts over", () => {
    const sent = new Map([["document:d1:2027-01-10", [30, 15, 7]]]);
    const renewed = { company: "c", companyName: "Acme", entity: "document", entityId: "d1", label: "GST", expiryDate: "2028-01-10" };
    assert.equal(planReminders([renewed], sent, "2027-12-11")[0].threshold, 30);
  });

  test("message wording", () => {
    const [reminder] = planReminders(
      [{ company: "c", companyName: "Acme", entity: "registration", entityId: "r", label: "GSTIN 27AAAA", expiryDate: "2026-12-08" }],
      new Map(),
      "2026-12-01"
    );
    assert.equal(reminder.message, "Acme: GSTIN 27AAAA expires in 7 days (08/12/2026).");
  });
});

describe("settings", () => {
  test("defaults and working days kept as 0-6 numbers", () => {
    const { errors, values } = normaliseSettings({ workingDays: [5, 1, "2", 3, 4, 1] });
    assert.deepEqual(errors, {});
    assert.deepEqual(values.workingDays, [1, 2, 3, 4, 5]);
    assert.equal(values.currency, "INR");
    assert.equal(values.timezone, "Asia/Kolkata");
    assert.equal(values.dateFormat, "DD/MM/YYYY");
  });

  test("financial year locked to April in India, free elsewhere", () => {
    assert.equal(normaliseSettings({ country: "India", financialYearStartMonth: 1, workingDays: [1] }).values.financialYearStartMonth, 4);
    assert.equal(normaliseSettings({ country: "Singapore", financialYearStartMonth: 1, workingDays: [1] }).values.financialYearStartMonth, 1);
    assert.equal(financialYearEndMonth(4), 3);
    assert.equal(financialYearEndMonth(1), 12);
  });

  test("invalid values", () => {
    const { errors } = normaliseSettings({ workingDays: [], timezone: "Mars/Base", currency: "RUPEE", dateFormat: "D-M-Y" });
    assert.ok(errors.workingDays);
    assert.ok(errors.timezone);
    assert.ok(errors.currency);
    assert.ok(errors.dateFormat);
    assert.ok(normaliseSettings({ workingDays: [7] }).errors.workingDays);
  });
});

describe("contact validators", () => {
  test("email, mobile, phone, website", () => {
    assert.equal(validateEmail(" HR@Acme.in ").value, "hr@acme.in");
    assert.equal(validateEmail("hr@acme").ok, false);
    assert.equal(validateMobile("+91 98765 43210").value, "9876543210");
    assert.equal(validateMobile("5876543210").ok, false);
    assert.equal(validatePhone("022-2345 6789").ok, true);
    assert.equal(validatePhone("12345").ok, false);
    assert.equal(validateWebsite("acme.in").value, "https://acme.in");
    assert.equal(validateWebsite("javascript:alert(1)").ok, false);
  });

  test("individual signatories need a personal PAN", () => {
    assert.equal(validateSignatoryPan("ABCPA1234F", "director").ok, true);
    assert.equal(validateSignatoryPan("ABCCA1234F", "director").ok, false);
    assert.equal(validateSignatoryPan("ABCCA1234F", "authorized_representative").ok, true);
  });
});

describe("section status 04-09", () => {
  const company = { name: "Acme" };
  test("settings start only once saved", () => {
    assert.equal(computeProfileStatus({ ...company, currency: "INR", workingDays: [1] }).sections.settings.status, "not_started");
    assert.equal(computeProfileStatus({ ...company, settingsSavedAt: new Date() }).sections.settings.status, "complete");
  });

  test("issues turn a started section to needs attention", () => {
    const status = computeProfileStatus(company, {
      bankAccountCount: 1,
      signatoryCount: 1,
      documentCount: 2,
      attention: { bank: ["Account •••• 4521 has a change waiting for approval."], signatories: ["A's DSC expires in 5 days."], documents: [] },
    });
    assert.equal(status.sections.bank.status, "needs_attention");
    assert.equal(status.sections.signatories.status, "needs_attention");
    assert.equal(status.sections.documents.status, "complete");
    assert.equal(status.sections.portals.status, "not_started");
  });

  test("contact: required fields drive completeness", () => {
    const partial = computeProfileStatus({ ...company, contactEmail: "a@b.in" }).sections.contact;
    assert.equal(partial.status, "needs_attention");
    assert.deepEqual(partial.missing, ["hrEmail", "phone", "primaryContactName", "primaryContactDesignation"]);
  });
});
