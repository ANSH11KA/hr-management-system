import { describe, test } from "node:test";
import assert from "node:assert/strict";

import {
  DOCUMENT_CATEGORIES,
  ENTITY_PROOF,
  ENTITY_TYPES,
  entityProof,
  proofCategoryMatches,
} from "../src/modules/organization/utils/companyProfileConstants.js";
import { gstinCheckChar, validateProofNumber } from "../src/modules/organization/utils/companyValidators.js";
import { computeProfileStatus } from "../src/modules/organization/services/companyProfileStatus.js";
import {
  DOCUMENT_CATEGORIES as CLIENT_DOCUMENT_CATEGORIES,
  ENTITY_PROOF as CLIENT_ENTITY_PROOF,
  registrationLabel as clientRegistrationLabel,
  proofCategoryFor as clientProofCategoryFor,
} from "../../client/src/modules/organization/config/companyOptions.js";

const GSTIN = (() => {
  const first14 = "27AAPCA1234F1Z";
  return first14 + gstinCheckChar(first14);
})();

// What each entity type (or proprietorship option) must resolve to.
//   valid / invalid: a number that passes / fails the number format.
const EXPECTED = {
  private_limited: {
    title: "Certificate of Incorporation",
    category: "certificate_of_incorporation",
    label: "CIN",
    numberRequired: true,
    valid: "U72900MH2019PTC123456",
    invalid: "AAB-1234",
    supporting: ["moa", "aoa"],
  },
  public_limited: {
    title: "Certificate of Incorporation",
    category: "certificate_of_incorporation",
    label: "CIN",
    numberRequired: true,
    valid: "L17110MH1973PLC019786",
    invalid: "L17110MH1973",
    supporting: ["moa", "aoa"],
  },
  opc: {
    title: "Certificate of Incorporation",
    category: "certificate_of_incorporation",
    label: "CIN",
    numberRequired: true,
    valid: "U74999KA2020OPC134567",
    invalid: "AAB-1234",
    supporting: ["moa", "aoa"],
  },
  section8: {
    title: "Certificate of Incorporation",
    category: "certificate_of_incorporation",
    label: "CIN",
    numberRequired: true,
    valid: "U85300DL2015NPL281234",
    invalid: "U85300DL2015NPL28123",
    supporting: ["moa", "aoa", "section8_licence"],
  },
  producer: {
    title: "Certificate of Incorporation",
    category: "certificate_of_incorporation",
    label: "CIN",
    numberRequired: true,
    valid: "U01400MH2018PTC312345",
    invalid: "PRODUCER-1",
    supporting: ["moa", "aoa"],
  },
  llp: {
    title: "Certificate of Incorporation",
    category: "certificate_of_incorporation",
    label: "LLPIN",
    numberRequired: true,
    valid: "AAB-1234",
    invalid: "U72900MH2019PTC123456",
    supporting: ["llp_agreement"],
  },
  partnership: {
    title: "Partnership Deed",
    category: "partnership_deed",
    label: "Firm registration no.",
    numberRequired: false,
    valid: "rf/123/2015",
    normalised: "RF/123/2015",
    invalid: "x".repeat(61),
    supporting: ["firm_registration_certificate"],
  },
  "proprietorship/udyam": {
    title: "Udyam certificate",
    category: "udyam_certificate",
    label: "Udyam no.",
    numberRequired: true,
    valid: "UDYAM-MH-12-1234567",
    invalid: "UDYAM-12345",
    supporting: [],
  },
  "proprietorship/gst": {
    title: "GST certificate",
    category: "gst_certificate",
    label: "GSTIN",
    numberRequired: true,
    valid: GSTIN,
    invalid: "27AAPCA1234F1Z0",
    supporting: [],
  },
  "proprietorship/shops_establishment": {
    title: "Shops & Establishment licence",
    category: "shops_establishment",
    label: "Licence no.",
    numberRequired: true,
    valid: "SE/MUM/2021/889",
    invalid: "x".repeat(61),
    supporting: [],
  },
  trust: {
    title: "Trust Deed (registered)",
    category: "trust_deed",
    label: "Trust registration no.",
    numberRequired: true,
    valid: "E-12345 (MUM)",
    invalid: "x".repeat(61),
    supporting: ["registration_12a", "registration_80g"],
  },
  society: {
    title: "Certificate of Registration",
    category: "society_registration_certificate",
    label: "Registration no.",
    numberRequired: true,
    valid: "S/1234/2010",
    invalid: "x".repeat(61),
    supporting: ["bye_laws"],
  },
  cooperative: {
    title: "Certificate of Registration",
    category: "society_registration_certificate",
    label: "Registration no.",
    numberRequired: true,
    valid: "MUM/HSG/1234",
    invalid: "x".repeat(61),
    supporting: ["bye_laws"],
  },
  foreign: {
    title: "Certificate of Registration (FC-1)",
    category: "fc1_certificate",
    label: "FCRN",
    numberRequired: true,
    valid: "F01234",
    invalid: "x".repeat(61),
    supporting: [],
  },
  other: {
    title: "Registration document",
    category: "other",
    label: "Registration no.",
    numberRequired: false,
    valid: "ANY-123",
    invalid: "x".repeat(61),
    supporting: [],
  },
};

const cases = Object.entries(EXPECTED).map(([key, expected]) => {
  const [entityType, option = ""] = key.split("/");
  return { key, entityType, option, expected };
});

const basicStatus = (company) => computeProfileStatus(company).sections.basic;

describe("ENTITY_PROOF covers every entity type", () => {
  test("one rule per entity type, and no others", () => {
    assert.deepEqual(Object.keys(ENTITY_PROOF).sort(), [...ENTITY_TYPES].sort());
  });

  test("every expected case is tested", () => {
    const tested = new Set(cases.map(({ entityType }) => entityType));
    for (const type of ENTITY_TYPES) assert.ok(tested.has(type), `${type} has no test case`);
  });

  test("every proof and supporting category is a document category", () => {
    for (const rule of Object.values(ENTITY_PROOF)) {
      const proofs = rule.options ? rule.options.map((item) => item.proof) : [rule.proof];
      for (const { category } of [...proofs, ...rule.supporting]) {
        assert.ok(DOCUMENT_CATEGORIES.includes(category), category);
      }
    }
  });
});

describe("rules per entity type", () => {
  for (const { key, entityType, option, expected } of cases) {
    describe(key, () => {
      const rule = entityProof(entityType, option);

      test("proof, number label and supporting documents", () => {
        assert.equal(rule.proof.title, expected.title);
        assert.equal(rule.proof.category, expected.category);
        assert.equal(rule.proof.required, true);
        assert.ok(rule.proof.hint.length > 0);
        assert.equal(rule.number.label, expected.label);
        assert.equal(rule.number.required, expected.numberRequired);
        assert.deepEqual(rule.supporting.map((item) => item.category), expected.supporting);
        assert.equal(rule.option, option);
      });

      test("number format", () => {
        const good = validateProofNumber(expected.valid, rule.number);
        assert.equal(good.ok, true, good.error);
        if (expected.normalised) assert.equal(good.value, expected.normalised);
        assert.equal(validateProofNumber(expected.invalid, rule.number).ok, false);
        assert.equal(validateProofNumber("", rule.number).ok, true, "empty is checked by `required`, not the format");
      });

      test("section is complete with only the mandatory proof", () => {
        const company = {
          name: "Acme",
          entityType,
          registrationProofOption: option,
          registrationProofDocument: "proof-id",
          registrationNumber: expected.numberRequired ? expected.valid : "",
        };
        const status = basicStatus(company);
        assert.equal(status.status, "complete", `missing: ${status.missing.join(", ")}`);
      });

      test("section needs attention without the proof", () => {
        const status = basicStatus({
          name: "Acme",
          entityType,
          registrationProofOption: option,
          registrationNumber: expected.valid,
        });
        assert.equal(status.status, "needs_attention");
        assert.deepEqual(status.missing, ["registrationProof"]);
      });

      test("client labels and upload category match", () => {
        assert.equal(clientRegistrationLabel(entityType, option), expected.label);
        assert.equal(clientProofCategoryFor(entityType, option), expected.category);
      });
    });
  }
});

describe("optional numbers", () => {
  for (const entityType of ["partnership", "other"]) {
    test(`${entityType}: the number is not required`, () => {
      const status = basicStatus({ name: "Acme", entityType, registrationProofDocument: "proof-id" });
      assert.equal(status.status, "complete");
      assert.ok(!status.missing.includes("registrationNumber"));
    });
  }
});

describe("proprietorship: one of several proofs", () => {
  test("lists Udyam, GST and Shops & Establishment", () => {
    assert.deepEqual(
      ENTITY_PROOF.proprietorship.options.map((item) => item.value),
      ["udyam", "gst", "shops_establishment"]
    );
  });

  test("without a pick there is no proof or number rule", () => {
    const rule = entityProof("proprietorship", "");
    assert.equal(rule.proof, null);
    assert.equal(rule.number, null);
    assert.equal(rule.option, "");
    assert.equal(entityProof("proprietorship", "passport").option, "");
  });

  test("a number without a pick is rejected", () => {
    assert.equal(validateProofNumber("UDYAM-MH-12-1234567", null).ok, false);
  });

  test("a proof without a pick does not complete the section", () => {
    const status = basicStatus({
      name: "Acme",
      entityType: "proprietorship",
      registrationProofDocument: "proof-id",
      registrationNumber: "UDYAM-MH-12-1234567",
    });
    assert.equal(status.status, "needs_attention");
    assert.ok(status.missing.includes("registrationProof"));
  });

  test("the label follows the pick", () => {
    assert.equal(clientRegistrationLabel("proprietorship", "udyam"), "Udyam no.");
    assert.equal(clientRegistrationLabel("proprietorship", "gst"), "GSTIN");
    assert.equal(clientRegistrationLabel("proprietorship", "shops_establishment"), "Licence no.");
  });
});

describe("proof category check", () => {
  test("the expected category and legacy 'other' fit, others don't", () => {
    const rule = entityProof("partnership");
    assert.equal(proofCategoryMatches("partnership_deed", rule), true);
    assert.equal(proofCategoryMatches("other", rule), true);
    assert.equal(proofCategoryMatches("certificate_of_incorporation", rule), false);
  });

  test("switching the proprietorship proof needs a new file", () => {
    assert.equal(proofCategoryMatches("udyam_certificate", entityProof("proprietorship", "gst")), false);
  });
});

describe("no entity type yet", () => {
  test("number and proof both count as required", () => {
    const status = basicStatus({ name: "Acme" });
    assert.deepEqual(status.missing.sort(), ["entityType", "registrationNumber", "registrationProof"]);
  });
});

describe("client mirror", () => {
  test("client ENTITY_PROOF is identical to the server's", () => {
    assert.deepEqual(CLIENT_ENTITY_PROOF, ENTITY_PROOF);
  });

  test("client has a label for every server document category", () => {
    const client = new Set(CLIENT_DOCUMENT_CATEGORIES.map((item) => item.value));
    for (const category of DOCUMENT_CATEGORIES.filter((value) => value !== "logo")) {
      assert.ok(client.has(category), category);
    }
  });
});
