// Run with `npm test` (node --test).
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { aadhaarFieldValue, maskAadhaar, readAadhaarInput } from "./aadhaarInput.js";

// A Verhoeff-valid test number, not a real one.
const VALID = "234123412346";

describe("Aadhaar input", () => {
  it("accepts the last 4, a masked number, or a valid full number", () => {
    assert.equal(readAadhaarInput("2346").last4, "2346");
    assert.equal(readAadhaarInput("XXXX XXXX 2346").last4, "2346");
    assert.deepEqual(readAadhaarInput("2341 2341 2346"), { last4: "2346", error: "", full: true });
  });

  it("refuses a full number with a wrong check digit", () => {
    const read = readAadhaarInput("2341 2341 2345");
    assert.equal(read.last4, "");
    assert.match(read.error, /isn't valid/);
  });

  it("a valid full number is masked as soon as it's typed", () => {
    assert.equal(aadhaarFieldValue(VALID), "XXXX XXXX 2346");
    assert.equal(aadhaarFieldValue("2341"), "2341", "partial input stays");
    assert.equal(maskAadhaar("2346"), "XXXX XXXX 2346");
  });
});
