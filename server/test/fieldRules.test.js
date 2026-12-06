// Every field rule (src/shared/validation/fieldRules.js), and that the
// client's copy is identical.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

import { RULES, checkField, isRealDate, verhoeffValid, withLabel } from "../src/shared/validation/fieldRules.js";

const ctx = { today: "2026-12-06" };
const ok = (rule, value, c = ctx) => assert.equal(checkField(rule, value, c), "", `${rule}: "${value}" should pass`);
const bad = (rule, value, pattern, c = ctx) => {
  const message = checkField(rule, value, c);
  assert.notEqual(message, "", `${rule}: "${value}" should fail`);
  if (pattern) assert.match(message, pattern);
};
const clean = (rule, value) => RULES[rule].clean(value);

test("the client copy is identical", () => {
  const server = fs.readFileSync(new URL("../src/shared/validation/fieldRules.js", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  const client = fs.readFileSync(new URL("../../client/src/shared/fieldRules.js", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  assert.equal(client, server, "copy server/src/shared/validation/fieldRules.js to client/src/shared/fieldRules.js");
});

test("empty values pass every rule (required is the form's job)", () => {
  for (const name of Object.keys(RULES)) assert.equal(checkField(name, "", ctx), "", name);
});

describe("names and places", () => {
  test("name: letters, spaces, . ' - only; digits blocked while typing", () => {
    ok("name", "Asha");
    ok("name", "D'Souza");
    ok("name", "Mary-Ann K.");
    bad("name", "Asha2", /characters it can't contain/);
    bad("name", "A@b", /characters/);
    bad("name", "x".repeat(51), /at most 50/);
    assert.equal(clean("name", "As4ha  R@o"), "Asha Ro");
    assert.equal(withLabel(RULES.name, "Father's name").check("A1"), "Father's name has characters it can't contain.");
  });

  test("place: no digits", () => {
    ok("place", "Bengaluru");
    ok("place", "Port Blair (South Andaman)");
    bad("place", "Sector 5");
    bad("place", "A", /too short/);
    assert.equal(clean("place", "Delhi 110"), "Delhi ", "a trailing space stays while typing (New Delhi)");
    assert.equal(RULES.place.normalize("  New   Delhi "), "New Delhi");
  });

  test("address: letters, digits and common punctuation; needs a letter", () => {
    ok("address", "12/3, MG Road #4 (Near Park)");
    bad("address", "123", /letters/);
    bad("address", "Flat 1 <b>", /characters/);
    bad("address", "ab", /too short/);
    bad("address", "a".repeat(201), /at most 200/);
  });
});

describe("contact", () => {
  test("mobile: 10 digits, starting 6-9", () => {
    ok("mobile", "9876543210");
    ok("mobile", "98765 43210");
    bad("mobile", "5876543210", /starts with 6, 7, 8 or 9/);
    bad("mobile", "987654321", /10 digits/);
    bad("mobile", "98765a3210", /digits only/);
    assert.equal(clean("mobile", "+91 98765-43210"), "9198765432");
  });

  test("email", () => {
    ok("email", "asha.rao+hr@example.co.in");
    bad("email", "asha@");
    bad("email", "asha@example");
    bad("email", "as..ha@example.com");
    assert.equal(clean("email", " a b@c.com "), "ab@c.com");
    assert.equal(RULES.email.normalize(" Asha@Example.COM "), "asha@example.com");
  });

  test("PIN: 6 digits, not starting with 0", () => {
    ok("pin", "560038");
    bad("pin", "060038", /can't start with 0/);
    bad("pin", "56003", /6 digits/);
    assert.equal(clean("pin", "56a0038"), "560038");
  });
});

describe("dates", () => {
  test("isRealDate", () => {
    assert.ok(isRealDate("2024-02-29"));
    assert.ok(!isRealDate("2026-02-29"));
    assert.ok(!isRealDate("2026-13-01"));
  });

  test("DOB: real, not future, 18 to 80", () => {
    ok("dob", "1994-02-14");
    ok("dob", "2008-12-06");
    bad("dob", "2008-12-07", /at least 18/);
    bad("dob", "2027-01-01", /future/);
    bad("dob", "1940-01-01", /80 years/);
    bad("dob", "1994-02-30", /valid date/);
  });

  test("DOJ: at most 180 days ahead, after 18th birthday, at most 50 years back", () => {
    ok("doj", "2026-12-15");
    ok("doj", "2027-06-04");
    bad("doj", "2027-06-05", /180 days/);
    bad("doj", "1970-01-01", /50 years/);
    bad("doj", "2010-01-01", /before the employee turned 18/, { ...ctx, dob: "1994-02-14" });
  });
});

describe("identity numbers", () => {
  test("Verhoeff", () => {
    assert.ok(verhoeffValid("234123412346"));
    assert.ok(!verhoeffValid("234123412345"));
  });

  test("Aadhaar: last 4, masked, or a valid full number", () => {
    ok("aadhaar", "2346");
    ok("aadhaar", "XXXX XXXX 2346");
    ok("aadhaar", "2341 2341 2346");
    bad("aadhaar", "2341 2341 2345", /check digit/);
    bad("aadhaar", "0341 2341 2346");
    bad("aadhaar", "234", /last 4/);
    assert.equal(clean("aadhaar", "2341-a2341"), "23412341");
  });

  test("PAN: format and individual (4th letter P)", () => {
    ok("pan", "ABCPE1234F");
    ok("pan", "abcpe1234f");
    bad("pan", "AAACR1234K", /individual/);
    bad("pan", "ABCPE12345", /5 letters, 4 digits/);
    assert.equal(clean("pan", "abc pe-1234f9"), "ABCPE1234F");
  });

  test("passport, voter ID, driving licence", () => {
    ok("passport", "K1234567");
    bad("passport", "K0234567");
    bad("passport", "12345678");
    ok("voterId", "ABC1234567");
    bad("voterId", "AB12345678");
    ok("drivingLicence", "MH0220110012345");
    ok("drivingLicence", "MH02 2011 0012345");
    bad("drivingLicence", "MH0218110012345");
    assert.equal(clean("voterId", "abc-123 4567"), "ABC1234567");
  });
});

describe("bank and statutory", () => {
  test("IFSC", () => {
    ok("ifsc", "HDFC0001234");
    ok("ifsc", "sbin0a12b3c");
    bad("ifsc", "HDFC1001234");
    bad("ifsc", "HDF00001234");
  });

  test("account number: 9 to 18 digits", () => {
    ok("accountNumber", "123456789");
    ok("accountNumber", "123456789012345678");
    bad("accountNumber", "12345678", /9 to 18/);
    bad("accountNumber", "1234567890123456789", /9 to 18/);
    assert.equal(clean("accountNumber", "5010 0123-4567a89"), "50100123456789");
  });

  test("MICR 9, UAN 12, ESIC IP 10 digits", () => {
    ok("micr", "560240005");
    bad("micr", "56024000", /9 digits/);
    ok("uan", "100123456789");
    bad("uan", "10012345678", /12 digits/);
    ok("esicIp", "3112345678");
    bad("esicIp", "31123456781234567", /10 digits/);
  });
});

describe("numbers", () => {
  test("year of passing: 1950 to next year", () => {
    ok("year", "2016");
    ok("year", "2027");
    bad("year", "2028", /between 1950 and 2027/);
    bad("year", "1949");
    bad("year", "16", /4-digit/);
  });

  test("score: 0 to 100, up to 2 decimals", () => {
    ok("score", "8.75");
    ok("score", "92");
    bad("score", "100.5", /between 0 and 100/);
    bad("score", "8.755", /2 decimals/);
    assert.equal(clean("score", "8.7.5a"), "8.75");
  });

  test("CTC, probation, notice", () => {
    ok("ctc", "600000");
    bad("ctc", "500", /between 1,000/);
    bad("ctc", "6.5", /whole number/);
    ok("probation", "6");
    bad("probation", "25", /between 0 and 24/);
    ok("notice", "90");
    bad("notice", "181", /between 0 and 180/);
  });
});
