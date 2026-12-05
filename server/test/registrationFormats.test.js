// Registration number formats per type (shared companyValidators.js).
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import {
  REGISTRATION_FORMATS,
  gstinCheckChar,
  registrationFormatOf,
  validateFcrn,
  validateLin,
  validatePfNumber,
  validateStatutoryRegistration,
} from "../src/modules/organization/utils/companyValidators.js";
import { REGISTRATION_TYPES, entityProof } from "../src/modules/organization/utils/companyProfileConstants.js";
import { validateProofNumber } from "../src/modules/organization/utils/companyValidators.js";

const GSTIN = (() => {
  const first14 = "27AAPCA1234F1Z";
  return first14 + gstinCheckChar(first14);
})();

const passes = (result, value) => {
  assert.equal(result.ok, true, result.error);
  if (value !== undefined) assert.equal(result.value, value);
};
const fails = (result, pattern) => {
  assert.equal(result.ok, false, `expected a failure, got ${result.value}`);
  if (pattern) assert.match(result.error, pattern);
};

// type -> { state?, valid: [input, stored?][], invalid: input[] }
const CASES = {
  gstin: { valid: [[GSTIN]], invalid: ["27AAPCA1234F1Z0", "27AAPCA1234F"] },
  pf_establishment: {
    valid: [["MHBAN0012345000"], ["mh/ban/0012345/000", "MHBAN0012345000"], ["DL CPM 1234567 001", "DLCPM1234567001"]],
    invalid: ["MHBAN001234500", "MH1AN0012345000", "MHBAN0012345A00", "12345"],
  },
  pf_subcode: {
    valid: [["MHBAN0012345001"], ["MH/BAN/0012345/123", "MHBAN0012345123"]],
    invalid: ["MHBAN0012345000", "MHBAN00123450"],
  },
  esic_employer: { valid: [["31000123450001001"]], invalid: ["3100012345000100", "3100012345000100A"] },
  esic_subcode: { valid: [["31000123450001002"]], invalid: ["310001234500010021"] },
  pt_ptrc: {
    state: "Maharashtra",
    valid: [["27123456789P"], ["27 123456789 p", "27123456789P"]],
    invalid: ["28123456789P", "27123456789", "2712345678P"],
  },
  pt_ptec: { state: "MH", valid: [["27987654321P"]], invalid: ["27987654321A"] },
  shops_establishment: { valid: [["SE/MUM/2021/889"], ["ii-12.5", "II-12.5"]], invalid: ["AB", "x".repeat(31), "SE#123", "S&E-1"] },
  lwf: { valid: [["LWF/2020/45"]], invalid: ["L"] },
  factory_licence: { valid: [["FL-12345"]], invalid: ["FL_12345"] },
  clra_licence: { valid: [["CLRA/123/2022"]], invalid: ["(CLRA)"] },
  other: { valid: [["ABC.123"]], invalid: ["A,B"] },
};

describe("every registration type has cases", () => {
  test("cases cover REGISTRATION_TYPES", () => {
    assert.deepEqual(Object.keys(CASES).sort(), [...REGISTRATION_TYPES].sort());
  });
});

describe("statutory registrations", () => {
  for (const [type, { state, valid, invalid }] of Object.entries(CASES)) {
    test(`${type}${state ? ` (${state})` : ""}`, () => {
      for (const [input, stored] of valid) passes(validateStatutoryRegistration(type, input, { state }), stored);
      for (const input of invalid) fails(validateStatutoryRegistration(type, input, { state }));
      assert.equal(validateStatutoryRegistration(type, "", { state }).ok, true, "empty is checked by required, not format");
    });
  }

  test("PT outside Maharashtra uses the general format", () => {
    passes(validateStatutoryRegistration("pt_ptrc", "KA/PT/12345", { state: "Karnataka" }), "KA/PT/12345");
    passes(validateStatutoryRegistration("pt_ptec", "PT-99", {}), "PT-99");
    fails(validateStatutoryRegistration("pt_ptrc", "KA/PT/12345", { state: "Maharashtra" }), /27, then 9 digits/);
  });

  test("a PF sub-code can't have extension 000", () => {
    fails(validatePfNumber("MHBAN0012345000", { subcode: true }), /can't be 000/);
    passes(validatePfNumber("MHBAN0012345000"));
  });

  test("GSTIN still checks the company PAN", () => {
    fails(validateStatutoryRegistration("gstin", GSTIN, { pan: "AAPCB1234F" }), /must match the company PAN/);
  });
});

describe("LIN and FCRN", () => {
  test("LIN: 10 digits", () => {
    passes(validateLin("1234567890"), "1234567890");
    passes(validateLin(" 12345 67890 "), "1234567890");
    for (const bad of ["123456789", "12345678901", "A234567890", "LIN/123"]) fails(validateLin(bad), /10 digits/);
  });

  test("FCRN: F and 5 digits", () => {
    passes(validateFcrn("f01234"), "F01234");
    for (const bad of ["F1234", "F012345", "G01234", "01234"]) fails(validateFcrn(bad), /F followed by 5 digits/);
  });

  test("entity proof numbers: FCRN for foreign companies, the general format for firms, trusts, societies", () => {
    passes(validateProofNumber("F01234", entityProof("foreign").number));
    fails(validateProofNumber("F1234", entityProof("foreign").number), /^FCRN must match/);
    for (const type of ["partnership", "trust", "society", "cooperative", "other"]) {
      const rule = entityProof(type).number;
      passes(validateProofNumber("REG/2020/45", rule));
      fails(validateProofNumber("R", rule), new RegExp(`^${rule.label.replace(/[.]/g, "\\.")} must match`));
    }
    passes(validateProofNumber("SE/MUM/2021/889", entityProof("proprietorship", "shops_establishment").number));
  });
});

describe("hints and placeholders", () => {
  test("every type has a hint; fixed formats have a placeholder that passes", () => {
    for (const type of REGISTRATION_TYPES) {
      const state = type.startsWith("pt_") ? "Maharashtra" : undefined;
      const format = registrationFormatOf(type, { state });
      assert.ok(format.hint, type);
      if (format.placeholder) passes(validateStatutoryRegistration(type, format.placeholder, { state }));
    }
    assert.equal(registrationFormatOf("pt_ptrc", { state: "Goa" }).key, "general");
    passes(validateLin(REGISTRATION_FORMATS.lin.placeholder));
    passes(validateFcrn(REGISTRATION_FORMATS.fcrn.placeholder));
  });
});

test("client copy of the validators is identical", async () => {
  const read = (path) => readFile(new URL(path, import.meta.url), "utf8").then((text) => text.replace(/\r\n/g, "\n"));
  assert.equal(
    await read("../../client/src/modules/organization/utils/companyValidators.js"),
    await read("../src/modules/organization/utils/companyValidators.js")
  );
});
