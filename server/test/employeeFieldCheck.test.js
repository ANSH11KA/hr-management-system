// The Create employee request is checked with the form's rules, and the
// verification record keeps field names and sources only.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

import { checkCreateFields, cleanVerification } from "../src/modules/employees/utils/employeeFieldCheck.js";

const today = "2026-12-06";
const valid = () => ({
  email: "asha.rao@example.com",
  phone: "9876543210",
  joiningDate: "2026-12-15",
  probationMonths: "6",
  noticePeriodDays: "30",
  annualCtc: "600000",
  personal: { firstName: "Asha", lastName: "Rao", dateOfBirth: "1994-02-14", panNumber: "ABCPR1234K", aadhaarLast4: "XXXX XXXX 2346" },
  contact: { currentAddress: { pincode: "560038", addressLine: "12, 100 Feet Road", city: "Bengaluru", state: "Karnataka" } },
  bank: { accountHolderName: "Asha Rao", accountNumber: "50100123456789", ifscCode: "HDFC0001234", micr: "560240005" },
  statutory: { uan: "100123456789" },
  education: [{ qualification: "B.E.", passingYear: 2016, marks: "8.4" }],
});

describe("checkCreateFields", () => {
  test("a valid request passes", () => {
    assert.deepEqual(checkCreateFields(valid(), { today }), {});
  });

  test("each wrong value is reported at its form path", () => {
    const body = valid();
    body.personal.firstName = "Asha2";
    body.personal.dateOfBirth = "2010-01-01";
    body.personal.panNumber = "AAACR1234K";
    body.personal.aadhaarLast4 = "234123412345";
    body.personal.passportNumber = "12345678";
    body.phone = "5876543210";
    body.contact.currentAddress.pincode = "060038";
    body.contact.currentAddress.city = "Sector 5";
    body.noticePeriodDays = "200";
    body.annualCtc = "abc";
    body.bank.accountNumber = "1234";
    body.bank.ifscCode = "HDFC1001234";
    body.statutory.uan = "123";
    body.education[0].passingYear = 1900;
    const errors = checkCreateFields(body, { today });
    assert.deepEqual(Object.keys(errors).sort(), [
      "bank.accountNumber",
      "bank.ifscCode",
      "contact.current.city",
      "contact.current.pin",
      "contact.phone",
      "education.items.0.passingYear",
      "identity.aadhaarLast4",
      "identity.panNumber",
      "identity.passportNumber",
      "job.annualCtc",
      "job.joiningDate", // before the (new, 2010) date of birth's 18th birthday
      "job.noticeDays",
      "personal.dateOfBirth",
      "personal.firstName",
      "statutory.uan",
    ]);
    assert.equal(errors["personal.firstName"], "First name has characters it can't contain.");
    assert.equal(errors["contact.current.city"], "City has characters it can't contain.");
  });

  test("joining before the 18th birthday", () => {
    const body = valid();
    body.joiningDate = "2010-01-01";
    assert.match(checkCreateFields(body, { today })["job.joiningDate"], /turned 18/);
  });

  test("the create controller runs it and stores the verification record", () => {
    const source = fs.readFileSync(new URL("../src/modules/employees/controllers/employee.js", import.meta.url), "utf8");
    assert.match(source, /checkCreateFields\(/);
    assert.match(source, /verification: cleanVerification\(/);
  });
});

describe("cleanVerification", () => {
  test("keeps field names, actions and sources; drops anything else", () => {
    const by = "u1";
    const at = new Date("2026-12-06T10:00:00Z");
    const record = cleanVerification(
      {
        verified: [{ field: "identity.panNumber", source: "PAN", value: "ABCPR1234K" }, { field: "bad field!", source: "PAN" }],
        audit: [
          { field: "personal.lastName", action: "verification_removed", source: "Aadhaar + PAN", at: "2026-12-06T09:00:00Z" },
          { field: "personal.lastName", action: "delete_everything", source: "PAN" },
        ],
      },
      { by, at }
    );
    assert.deepEqual(record.verified, [{ field: "identity.panNumber", source: "PAN" }]);
    assert.equal(record.audit.length, 1);
    assert.equal(record.audit[0].by, by);
    assert.equal(record.audit[0].at.toISOString(), "2026-12-06T09:00:00.000Z");
    assert.equal(JSON.stringify(record).includes("ABCPR1234K"), false, "no values");
  });

  test("nothing sent: empty lists", () => {
    const record = cleanVerification(undefined, { by: "u1" });
    assert.deepEqual([record.verified, record.audit], [[], []]);
  });
});
