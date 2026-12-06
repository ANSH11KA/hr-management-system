// Company Profile fields checked with the shared field rules
// (shared/validation/fieldRules.js), place fields with the PIN-directory
// exception, and City following the district.
import { describe, test } from "node:test";
import assert from "node:assert/strict";

import { RULES, checkAs } from "../src/shared/validation/fieldRules.js";
import { directoryNames, placeError, placeErrors } from "../src/modules/organization/services/placeCheck.js";
import { normaliseBankPurposes, DEFAULT_BANK_PURPOSES } from "../src/modules/organization/utils/bankPurposes.js";
import { PLACE_FIELDS, cityForDistrict } from "../../client/src/components/form/addressLookup.js";

describe("organisation names", () => {
  test("letters, digits and & . , ' ( ) - / + @", () => {
    for (const name of ["Nest N Best Resorts Pvt. Ltd.", "3M India Limited", "A&B (India) Private Limited", "Tata Sons' Holdings", "R+D Labs/India"]) {
      assert.equal(checkAs("orgName", name, "Legal name"), "", name);
    }
  });

  test("other symbols are refused and blocked while typing", () => {
    assert.equal(checkAs("orgName", "Acme <script>", "Legal name"), "Legal name has characters it can't contain.");
    assert.equal(RULES.orgName.clean("Acme; Ltd* #1"), "Acme Ltd 1");
    assert.equal(checkAs("orgName", "1234", "Legal name"), "Legal name must contain letters.");
  });
});

describe("people, designations, numbers, addresses", () => {
  test("full names: letters and . ' - only", () => {
    assert.equal(checkAs("fullName", "Dr. Anil D'Souza-Rao", "Name"), "");
    assert.equal(checkAs("fullName", "Anil 2", "Name"), "Name has characters it can't contain.");
    assert.equal(RULES.fullName.clean("Anil2 Kumar"), "Anil Kumar");
  });

  test("designations: no digits", () => {
    assert.equal(checkAs("designation", "VP (Finance) & Accounts", "Designation"), "");
    assert.equal(checkAs("designation", "Manager 2", "Designation"), "Designation has characters it can't contain.");
  });

  test("document and certificate numbers", () => {
    assert.equal(checkAs("docNumber", "ROC/MUM/2019-123", "Number"), "");
    assert.equal(checkAs("docNumber", "AB#12", "Number"), "Number has characters it can't contain.");
    assert.equal(checkAs("docNumber", "---", "Number"), "Number must contain letters or digits.");
  });

  test("branch address up to 300; address lines block other symbols", () => {
    assert.equal(checkAs("longAddress", "Sandoz House, Worli, Mumbai, Maharashtra, 400018", "Branch address"), "");
    assert.match(checkAs("longAddress", "x".repeat(301), "Branch address"), /300/);
    assert.equal(RULES.address.clean("Flat 5; Tower *B*"), "Flat 5 Tower B");
  });

  test("bank account purposes use the organisation-name rule", () => {
    assert.equal(normaliseBankPurposes([{ label: "Petty cash <x>" }], DEFAULT_BANK_PURPOSES).errors["bankAccountPurposes.0.label"], "Purpose has characters it can't contain.");
  });
});

describe("place fields (country, state, district, locality, city)", () => {
  const directory = {
    pins: {
      110022: { state: "Delhi", districts: ["South West Delhi"], offices: [["R K Puram Sect12", 0]] },
      743126: { state: "West Bengal", districts: ["24 Paraganas North"], offices: [["Kankinara", 0]] },
    },
  };

  test("digits are refused and blocked while typing", () => {
    assert.equal(placeError("country", "India1"), "Country has characters it can't contain.");
    assert.equal(RULES.place.clean("Mumbai 400001"), "Mumbai ");
    assert.deepEqual(PLACE_FIELDS, ["country", "state", "district", "locality", "city"]);
  });

  test("names from the PIN directory are accepted as they are", () => {
    assert.deepEqual(placeErrors({ pin: "110022", locality: "R K Puram Sect12", city: "South West Delhi", state: "Delhi" }, { directory }), {});
    assert.deepEqual(placeErrors({ pin: "743126", district: "24 Paraganas North" }, { directory }), {});
    assert.ok(directoryNames("110022", directory).has("R K PURAM SECT12"));
  });

  test("...but only for that PIN", () => {
    assert.deepEqual(placeErrors({ pin: "743126", locality: "R K Puram Sect12" }, { directory }), {
      locality: "Locality has characters it can't contain.",
    });
  });
});

describe("City follows the district", () => {
  test("empty or automatic city takes the district", () => {
    assert.equal(cityForDistrict({ city: "", district: "Gautam Buddha Nagar" }), "Gautam Buddha Nagar");
    assert.equal(cityForDistrict({ city: "Ghaziabad", previousDistrict: "Ghaziabad", district: "Gautam Buddha Nagar" }), "Gautam Buddha Nagar");
    assert.equal(cityForDistrict({ city: "Ghaziabad", cityAuto: true, district: "Gautam Buddha Nagar" }), "Gautam Buddha Nagar");
  });

  test("a city the user typed is kept", () => {
    assert.equal(cityForDistrict({ city: "Noida", previousDistrict: "", district: "Gautam Buddha Nagar" }), null);
    assert.equal(cityForDistrict({ city: "", district: "" }), null);
  });
});
