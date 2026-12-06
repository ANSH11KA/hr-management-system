// Aadhaar: only the last 4 digits are stored or returned, anywhere.
// No database: models are built without a connection.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";

process.env.EMPLOYEE_DATA_KEY ||= crypto.randomBytes(32).toString("base64");

const { aadhaarLast4From, isValidAadhaar, maskAadhaar, moveAadhaarInput, verhoeffValid } = await import("../src/modules/employees/utils/aadhaar.js");
const { decryptEmployeeSubdocuments, decryptPrivateFields, encrypt, prepareSensitiveFields, storedAadhaarLast4 } = await import(
  "../src/modules/employees/utils/employeeEncryption.js"
);
const { normalizePersonal, normalizePersonalPatch } = await import("../src/modules/employees/utils/employeeUtils.js");
const { validateProfile } = await import("../src/modules/employees/utils/employeeValidation.js");
const { validateIdentity } = await import("../src/modules/employees/utils/onboardingRules.js");
const { default: Employee } = await import("../src/modules/employees/models/Employee.js");

// Valid test numbers (Verhoeff), not real ones.
const VALID = "234123412346";
const VALID_2 = "987654321096";

describe("aadhaarLast4From", () => {
  test("Verhoeff", () => {
    assert.ok(verhoeffValid(VALID));
    assert.ok(!verhoeffValid("234123412345"));
    assert.ok(isValidAadhaar(VALID_2));
    assert.ok(!isValidAadhaar("034123412346"), "can't start with 0 or 1");
  });

  test("last 4, masked, or a valid full number -> the last 4", () => {
    assert.deepEqual(aadhaarLast4From(""), { last4: "", error: "" });
    assert.deepEqual(aadhaarLast4From("1234"), { last4: "1234", error: "" });
    assert.deepEqual(aadhaarLast4From("XXXX XXXX 1234"), { last4: "1234", error: "" });
    assert.deepEqual(aadhaarLast4From("xxxx-xxxx-1234"), { last4: "1234", error: "" });
    assert.deepEqual(aadhaarLast4From("********1234"), { last4: "1234", error: "" });
    assert.deepEqual(aadhaarLast4From("2341 2341 2346"), { last4: "2346", error: "" });
  });

  test("a full number with a wrong check digit, or anything else, is refused", () => {
    assert.match(aadhaarLast4From("2341 2341 2345").error, /isn't valid/);
    assert.ok(aadhaarLast4From("12345").error);
    assert.ok(aadhaarLast4From("XXXX 1234").error);
    assert.equal(aadhaarLast4From("2341 2341 2345").last4, "");
  });

  test("maskAadhaar", () => {
    assert.equal(maskAadhaar("1234"), "XXXX XXXX 1234");
    assert.equal(maskAadhaar(""), "");
  });

  test("the older aadhaarNumber key is read as the Aadhaar input and dropped", () => {
    assert.deepEqual(moveAadhaarInput({ aadhaarNumber: VALID }), { aadhaarLast4: VALID });
    assert.deepEqual(moveAadhaarInput({ aadhaarNumber: "", aadhaarLast4: "1234" }), { aadhaarLast4: "1234" });
    assert.deepEqual(moveAadhaarInput({ firstName: "A" }), { firstName: "A" });
  });
});

describe("create and edit never store a full number", () => {
  test("edit form: masked, last 4 or full -> only aadhaarLast4", () => {
    for (const input of ["XXXX XXXX 2346", "2346", VALID]) {
      const personal = normalizePersonalPatch({ aadhaarNumber: input });
      assert.equal(validateProfile({ firstName: "A", lastName: "B", ...personal }, {}, []), null);
      const stored = prepareSensitiveFields(personal, {}).personal;
      assert.equal(stored.aadhaarLast4, "2346");
      assert.equal(stored.aadhaarNumber, "");
      assert.equal(JSON.stringify(stored).includes(VALID), false);
    }
  });

  test("edit form: a wrong full number is refused with a clear message", () => {
    const personal = normalizePersonal({ firstName: "A", lastName: "B", aadhaarNumber: "234123412345" });
    assert.match(validateProfile(personal, {}, []), /Aadhaar number isn't valid/);
  });

  test("create: a valid full number is checked, then reduced to the last 4", () => {
    const result = validateIdentity({ aadhaarNumber: VALID });
    assert.deepEqual(result.errors, {});
    assert.equal(result.values.aadhaarLast4, "2346");
    assert.equal(result.values.aadhaarNumber, "");
    assert.ok(validateIdentity({ aadhaarLast4: "234123412345" }).errors["personal.aadhaarLast4"]);
  });

  test("the model never stores aadhaarNumber, whatever is assigned", () => {
    const employee = new Employee({ personal: { aadhaarNumber: VALID, aadhaarLast4: "2346" } });
    assert.equal(employee.personal.aadhaarNumber, "");
    employee.personal.aadhaarNumber = encrypt(VALID);
    assert.equal(employee.personal.aadhaarNumber, "");
  });
});

describe("the API never returns a full number", () => {
  // An employee saved before aadhaarLast4: the full number, encrypted.
  const legacy = () => ({ toObject: () => ({ personal: { firstName: "A", aadhaarNumber: encrypt(VALID), aadhaarLast4: "" }, bank: {} }) });

  test("HR view: last 4 derived from the old number; the number itself removed", () => {
    const result = decryptPrivateFields(legacy());
    assert.equal(result.personal.aadhaarLast4, "2346");
    assert.equal("aadhaarNumber" in result.personal, false);
    assert.equal(JSON.stringify(result).includes(VALID), false);
  });

  test("self / manager view: the same", () => {
    const result = decryptEmployeeSubdocuments(legacy());
    assert.equal(result.personal.aadhaarLast4, "2346");
    assert.equal("aadhaarNumber" in result.personal, false);
  });

  test("storedAadhaarLast4 prefers aadhaarLast4", () => {
    assert.equal(storedAadhaarLast4({ aadhaarLast4: "1111", aadhaarNumber: encrypt(VALID) }), "1111");
    assert.equal(storedAadhaarLast4({}), "");
  });

  test("controllers: the employee list never selects it; update clears the old value", () => {
    const source = fs.readFileSync(new URL("../src/modules/employees/controllers/employee.js", import.meta.url), "utf8");
    assert.match(source, /"-personal\.aadhaarNumber "/);
    assert.match(source, /delete currentPersonal\.aadhaarNumber/);
    assert.doesNotMatch(source, /decrypt\(\s*currentPersonal\.aadhaarNumber/);
  });
});
