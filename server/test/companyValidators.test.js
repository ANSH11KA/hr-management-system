import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

import {
  validatePan,
  validateTan,
  validateGstin,
  gstinCheckChar,
  validateCin,
  validateLlpin,
  validateIfsc,
  validateUdyam,
  validatePin,
  validateEsic,
  validateRegistrationNumber,
  registrationNumberLabel,
} from "../src/modules/organization/utils/companyValidators.js";

const passes = (result, value) => {
  assert.equal(result.ok, true, result.error);
  if (value !== undefined) assert.equal(result.value, value);
};
const failsWith = (result, pattern) => {
  assert.equal(result.ok, false);
  assert.match(result.error, pattern);
};

describe("PAN", () => {
  test("accepts a valid PAN and normalises case and spaces", () => {
    passes(validatePan(" aapca 1234f "), "AAPCA1234F");
  });

  test("rejects malformed PANs", () => {
    for (const pan of ["AAPCA1234", "AAPCA12345", "1APCA1234F", "AAPCA1234FF"]) {
      failsWith(validatePan(pan), /5 letters, 4 digits/);
    }
  });

  test("4th character must fit the entity type", () => {
    passes(validatePan("AAPCA1234F", "private_limited"));
    passes(validatePan("AAPFA1234F", "llp"));
    passes(validatePan("AAPFA1234F", "partnership"));
    passes(validatePan("AAPTA1234F", "trust"));
    passes(validatePan("AAPAA1234F", "society"));
    passes(validatePan("ABCPA1234F", "proprietorship"));
    failsWith(validatePan("AAPFA1234F", "private_limited"), /company has "C"/);
    failsWith(validatePan("AAPCA1234F", "llp"), /firm or LLP has "F"/);
    failsWith(validatePan("AAPCA1234F", "trust"), /trust has "T"/);
  });

  test("entity types without a rule accept any valid PAN", () => {
    passes(validatePan("AAPCA1234F", "foreign"));
    passes(validatePan("AAPFA1234F", "other"));
    passes(validatePan("AAPFA1234F"));
  });

  test("empty is not an error (required is checked elsewhere)", () => {
    passes(validatePan("  "), "");
  });
});

describe("TAN", () => {
  test("valid and invalid", () => {
    passes(validateTan("muma12345b"), "MUMA12345B");
    failsWith(validateTan("MUM12345B"), /TAN/);
    failsWith(validateTan("MUMA1234BB"), /TAN/);
  });
});

describe("GSTIN", () => {
  const known = ["27AAPFU0939F1ZV", "29AAGCB7383J1Z4", "33AAACH7409R1Z8", "24AAACC1206D1ZM"];

  test("check character matches published GSTINs", () => {
    for (const gstin of known) {
      assert.equal(gstinCheckChar(gstin.slice(0, 14)), gstin[14], gstin);
      passes(validateGstin(gstin), gstin);
    }
  });

  test("rejects a wrong check character", () => {
    failsWith(validateGstin("27AAPFU0939F1ZA"), /check digit/);
  });

  test("rejects malformed GSTINs", () => {
    failsWith(validateGstin("27AAPFU0939F1Z"), /15 characters/);
    failsWith(validateGstin("27AAPFU0939F0ZV"), /15 characters/); // 13th char cannot be 0
    failsWith(validateGstin("27AAPFU0939F1XV"), /15 characters/); // 14th char must be Z
  });

  test("rejects unknown state codes", () => {
    const body = "AAPFU0939F1Z";
    const gstin = `25${body}${gstinCheckChar(`25${body}`)}`;
    failsWith(validateGstin(gstin), /not a GST state code/);
  });

  test("derives the state from the first two digits", () => {
    const result = validateGstin("27AAPFU0939F1ZV");
    assert.equal(result.stateCode, "27");
    assert.equal(result.stateName, "Maharashtra");
    assert.equal(validateGstin("29AAGCB7383J1Z4").stateName, "Karnataka");
  });

  test("characters 3-12 must match the company PAN", () => {
    passes(validateGstin("27AAPFU0939F1ZV", { pan: "aapfu0939f" }));
    failsWith(validateGstin("27AAPFU0939F1ZV", { pan: "AAPCA1234F" }), /must match the company PAN/);
  });
});

describe("CIN, LLPIN, IFSC, Udyam, ESIC, PIN", () => {
  test("CIN", () => {
    passes(validateCin("u72900mh2019ptc123456"), "U72900MH2019PTC123456");
    passes(validateCin("L17110MH1973PLC019786"));
    failsWith(validateCin("X72900MH2019PTC123456"), /CIN/);
    failsWith(validateCin("U72900MH2019PTC12345"), /CIN/);
  });

  test("LLPIN", () => {
    passes(validateLlpin("aab-1234"), "AAB-1234");
    failsWith(validateLlpin("AAB1234"), /LLPIN/);
    failsWith(validateLlpin("AA-1234"), /LLPIN/);
  });

  test("IFSC", () => {
    passes(validateIfsc("hdfc0001234"), "HDFC0001234");
    passes(validateIfsc("SBIN0ABC123"));
    failsWith(validateIfsc("HDFC1001234"), /IFSC/);
    failsWith(validateIfsc("HDF00001234"), /IFSC/);
  });

  test("Udyam", () => {
    passes(validateUdyam("udyam-mh-12-1234567"), "UDYAM-MH-12-1234567");
    failsWith(validateUdyam("UDYAM-MH-1-1234567"), /Udyam/);
    failsWith(validateUdyam("UDYAM-MH-12-123456"), /Udyam/);
  });

  test("ESIC", () => {
    passes(validateEsic("31000123450001001"));
    failsWith(validateEsic("3100012345000100"), /17 digits/);
  });

  test("PIN", () => {
    passes(validatePin("400 001"), "400001");
    failsWith(validatePin("040001"), /cannot start with 0/);
    failsWith(validatePin("40001"), /6 digits/);
  });
});

describe("registration number by entity type", () => {
  test("label follows the entity type", () => {
    assert.equal(registrationNumberLabel("private_limited"), "CIN");
    assert.equal(registrationNumberLabel("llp"), "LLPIN");
    assert.equal(registrationNumberLabel("partnership"), "Firm Reg. No.");
    assert.equal(registrationNumberLabel("trust"), "Reg. No.");
    assert.equal(registrationNumberLabel("society"), "Reg. No.");
    assert.equal(registrationNumberLabel("other"), "Registration No.");
  });

  test("companies need a CIN, LLPs an LLPIN, others free text", () => {
    passes(validateRegistrationNumber("U72900MH2019PTC123456", "opc"));
    failsWith(validateRegistrationNumber("AAB-1234", "private_limited"), /CIN/);
    passes(validateRegistrationNumber("AAB-1234", "llp"));
    passes(validateRegistrationNumber("reg/2020/45", "trust"), "REG/2020/45");
    failsWith(validateRegistrationNumber("x".repeat(61), "trust"), /60 characters/);
  });
});

test("client copy of the validators is identical to the server copy", async () => {
  const read = (relative) => readFile(fileURLToPath(new URL(relative, import.meta.url)), "utf8");
  const strip = (text) => text.replace(/\r\n/g, "\n");
  const server = await read("../src/modules/organization/utils/companyValidators.js");
  const client = await read("../../client/src/modules/organization/utils/companyValidators.js");
  assert.equal(strip(client), strip(server), "Copy server/.../companyValidators.js over the client copy.");
});
