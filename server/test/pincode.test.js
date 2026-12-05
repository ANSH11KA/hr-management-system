// PIN directory: building the data file, the lookup, and how the address
// form picks district and locality. No database or network access.
import { describe, test } from "node:test";
import assert from "node:assert/strict";

import {
  buildPincodeIndex,
  cleanOfficeName,
  expandPinEntry,
  parseCsv,
  titleCase,
} from "../src/modules/organization/utils/pincodeData.js";
import { lookupPin, lookupPinIn, setPincodeDirectory } from "../src/modules/organization/services/pincodeService.js";
import {
  chooseLocality,
  localityRequired,
  matchOffice,
  planPinFill,
} from "../../client/src/components/form/addressLookup.js";

// Rows as data.gov.in returns them.
const ROWS = [
  { pincode: "400093", officename: "Chakala MIDC S.O", district: "MUMBAI", statename: "MAHARASHTRA" },
  { pincode: "400093", officename: "Andheri East S.O", district: "MUMBAI", statename: "MAHARASHTRA" },
  { pincode: "400093", officename: "Andheri B.O", district: "MUMBAI", statename: "MAHARASHTRA" },
  { pincode: "504273", officename: "Kothimir B.O", district: "KUMURAM BHEEM ASIFABAD", statename: "TELANGANA" },
  { pincode: "110001", officename: "New Delhi G.P.O.", district: "NEW DELHI", statename: "DELHI" },
  { pincode: "110001", officename: "Connaught Place S.O", district: "CENTRAL DELHI", statename: "DELHI" },
  { pincode: "110001", officename: "Janpath B.O", district: "NEW DELHI", statename: "DELHI" },
  { pincode: "012345", officename: "Bad PIN", district: "X", statename: "Y" },
  { pincode: "504273", officename: "NA", district: "NA", statename: "NA" },
];

const DIRECTORY = buildPincodeIndex(ROWS, { datasetUpdated: "2025-10-03T04:04:14Z", builtAt: "2026-12-05T00:00:00Z" });
const lookup = (pin) => expandPinEntry(pin, DIRECTORY.pins[pin]);

describe("building the data file", () => {
  test("names are cleaned and title-cased", () => {
    assert.equal(cleanOfficeName("Kothimir B.O"), "Kothimir");
    assert.equal(cleanOfficeName("ANDHERI EAST S.O"), "Andheri East");
    assert.equal(cleanOfficeName("Mumbai G.P.O."), "Mumbai GPO");
    assert.equal(cleanOfficeName("Fort H.O"), "Fort");
    assert.equal(titleCase("JAMMU AND KASHMIR"), "Jammu and Kashmir");
    assert.equal(titleCase("KUMURAM BHEEM ASIFABAD"), "Kumuram Bheem Asifabad");
  });

  test("entries keyed by PIN with state, districts and offices; bad rows skipped", () => {
    assert.deepEqual(Object.keys(DIRECTORY.pins), ["110001", "400093", "504273"]);
    assert.deepEqual(DIRECTORY.pins["400093"], {
      state: "Maharashtra",
      districts: ["Mumbai"],
      offices: [["Andheri", 0], ["Andheri East", 0], ["Chakala Midc", 0]],
    });
    assert.deepEqual(DIRECTORY.pins["110001"].districts, ["New Delhi", "Central Delhi"]);
  });

  test("source and dates are stored in the file", () => {
    assert.equal(DIRECTORY.source.resourceId, "5c2f62fe-5afa-4119-a499-fec9d604d5bd");
    assert.match(DIRECTORY.source.url, /^https:\/\/www\.data\.gov\.in\//);
    assert.match(DIRECTORY.source.licence, /GODL/);
    assert.equal(DIRECTORY.source.datasetUpdated, "2025-10-03T04:04:14Z");
    assert.equal(DIRECTORY.source.records, 7);
    assert.equal(DIRECTORY.source.pins, 3);
  });

  test("CSV with quotes", () => {
    const rows = parseCsv('﻿pincode,officename,statename\r\n400093,"Andheri, East S.O",MAHARASHTRA\r\n');
    assert.deepEqual(rows, [{ pincode: "400093", officename: "Andheri, East S.O", statename: "MAHARASHTRA" }]);
  });
});

describe("GET /organization/pincode/:pin", () => {
  test("validates the PIN with the shared validator", () => {
    setPincodeDirectory(DIRECTORY);
    assert.throws(() => lookupPin("012345"), (error) => error.statusCode === 400);
    assert.throws(() => lookupPin("4000"), (error) => error.statusCode === 400);
  });

  test("found and not found", () => {
    setPincodeDirectory(DIRECTORY);
    const found = lookupPin(" 400093 ");
    assert.equal(found.state, "Maharashtra");
    assert.equal(found.country, "India");
    assert.deepEqual(found.offices.map((office) => office.name), ["Andheri", "Andheri East", "Chakala Midc"]);
    assert.throws(() => lookupPin("999999"), (error) => error.statusCode === 404);
  });

  test("not installed: a normal answer, { available: false }, not an error", () => {
    assert.deepEqual(lookupPinIn(null, "400093"), { available: false, pin: "400093" });
    // The PIN is still validated first.
    assert.throws(() => lookupPinIn(null, "4000"), (error) => error.statusCode === 400);
  });

  test("installed: available is true", () => {
    const found = lookupPinIn(DIRECTORY, "504273");
    assert.equal(found.available, true);
    assert.deepEqual(found.offices, [{ name: "Kothimir", district: "Kumuram Bheem Asifabad" }]);
  });

  test("the bundled file, when present, or { available: false }", () => {
    setPincodeDirectory(null);
    const result = lookupPin("400093");
    if (!result.available) {
      assert.deepEqual(result, { available: false, pin: "400093" });
      return;
    }
    assert.equal(result.state, "Maharashtra");
    assert.ok(result.offices.length > 0);
  });
});

describe("choosing the locality", () => {
  test("a single post office is selected", () => {
    const choice = chooseLocality(lookup("504273"));
    assert.equal(choice.value, "Kothimir");
    assert.equal(choice.needsChoice, false);
  });

  test("several: the one named in the address lines (any case, whole words)", () => {
    const choice = chooseLocality(lookup("400093"), { texts: ["Plot 5, CHAKALA MIDC road", ""] });
    assert.equal(choice.value, "Chakala Midc");
  });

  test("the longest name wins when one contains another", () => {
    assert.equal(chooseLocality(lookup("400093"), { texts: ["Near Andheri East station"] }).value, "Andheri East");
    assert.equal(chooseLocality(lookup("400093"), { texts: ["Andheri West, Mumbai"] }).value, "Andheri");
  });

  test("the OCR address is used too", () => {
    const choice = chooseLocality(lookup("400093"), { texts: ["", "", "ACME LTD, Andheri East, Mumbai 400093"] });
    assert.equal(choice.value, "Andheri East");
  });

  test("no match: left for the user, required", () => {
    const choice = chooseLocality(lookup("400093"), { texts: ["Plot 5, MIDC Road"] });
    assert.equal(choice.value, "");
    assert.equal(choice.needsChoice, true);
    assert.deepEqual(choice.options, ["Andheri", "Andheri East", "Chakala Midc"]);
    assert.equal(localityRequired(lookup("400093"), { pin: "400093", locality: "" }), true);
    assert.equal(localityRequired(lookup("504273"), { pin: "504273", locality: "" }), false);
  });

  test("partial words don't match", () => {
    assert.equal(matchOffice(lookup("400093").offices, ["Andherie"]), null);
  });
});

describe("filling the form", () => {
  const all = () => true;

  test("single office: country, state, district, locality and city", () => {
    const { patch, needsLocality } = planPinFill({ lookup: lookup("504273"), current: { pin: "504273" }, fillable: all });
    assert.deepEqual(patch, {
      country: "India",
      state: "Telangana",
      district: "Kumuram Bheem Asifabad",
      locality: "Kothimir",
      city: "Kumuram Bheem Asifabad",
    });
    assert.equal(needsLocality, false);
  });

  test("several offices, matched against address line 1", () => {
    const { patch } = planPinFill({ lookup: lookup("400093"), current: { pin: "400093", line1: "Andheri East" }, fillable: all });
    assert.equal(patch.locality, "Andheri East");
    assert.equal(patch.district, "Mumbai");
  });

  test("several offices, no match: locality left empty and required", () => {
    const { patch, needsLocality, localityOptions } = planPinFill({
      lookup: lookup("400093"),
      current: { pin: "400093", line1: "Plot 5" },
      fillable: all,
    });
    assert.equal(patch.locality, undefined);
    assert.equal(needsLocality, true);
    assert.equal(localityOptions.length, 3);
  });

  test("a PIN in two districts: district from the matched office, else a choice", () => {
    const matched = planPinFill({ lookup: lookup("110001"), current: { line1: "Connaught Place" }, fillable: all });
    assert.equal(matched.patch.district, "Central Delhi");
    assert.equal(matched.patch.locality, "Connaught Place");

    const open = planPinFill({ lookup: lookup("110001"), current: { line1: "Somewhere" }, fillable: all });
    assert.equal(open.patch.district, undefined);
    assert.equal(open.needsDistrict, true);
    assert.deepEqual(open.districtOptions, ["New Delhi", "Central Delhi"]);
  });

  test("a district the user chose narrows the localities", () => {
    const { patch } = planPinFill({
      lookup: lookup("110001"),
      current: { district: "New Delhi", line1: "Janpath" },
      fillable: (field) => field !== "district",
    });
    assert.equal(patch.locality, "Janpath");
    assert.equal(patch.district, undefined);
  });

  test("fields edited by hand are never replaced", () => {
    const current = { pin: "504273", state: "My State", locality: "My Area", city: "Hyderabad" };
    const handEdited = new Set(["state", "locality", "city"]);
    const { patch } = planPinFill({ lookup: lookup("504273"), current, fillable: (field) => !handEdited.has(field) });
    assert.deepEqual(patch, { country: "India", district: "Kumuram Bheem Asifabad" });
  });
});
