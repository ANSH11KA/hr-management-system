// Locality suggestions: GET /organization/pincode/:pin/localities (merge,
// order, limit, the saved-locality query and its indexes), the optional LGD
// input of the build script, and the combobox filtering in the browser.
// No database: the saved localities are passed in.
import { describe, test } from "node:test";
import assert from "node:assert/strict";

import CompanyAddress from "../src/modules/organization/models/CompanyAddress.js";
import Location from "../src/modules/organization/models/Location.js";
import { addLgdPlaces, buildPincodeIndex, lgdColumns } from "../src/modules/organization/utils/pincodeData.js";
import {
  LOCALITY_LIMIT,
  localitiesFor,
  mergeLocalities,
  savedLocalityPipeline,
} from "../src/modules/organization/services/localityService.js";
import { loadPincodeDirectory, setPincodeDirectory } from "../src/modules/organization/services/pincodeService.js";
import {
  LOCALITY_SOURCE_LABELS,
  filterLocalities,
  officeSuggestions,
  suggestionsForDistrict,
} from "../../client/src/components/form/addressLookup.js";

const ROWS = [
  { pincode: "201102", officename: "Loni B.O", district: "GHAZIABAD", statename: "UTTAR PRADESH" },
  { pincode: "201102", officename: "Loni Dehat S.O", district: "GHAZIABAD", statename: "UTTAR PRADESH" },
  { pincode: "201102", officename: "Ankur Vihar B.O", district: "GHAZIABAD", statename: "UTTAR PRADESH" },
  { pincode: "110001", officename: "Janpath B.O", district: "NEW DELHI", statename: "DELHI" },
  { pincode: "110001", officename: "Connaught Place S.O", district: "CENTRAL DELHI", statename: "DELHI" },
];
const DIRECTORY = buildPincodeIndex(ROWS);
const names = (list) => list.map((item) => item.name);
const savedOf = (saved) => async () => saved;

describe("merging the suggestions", () => {
  test("post offices, then saved (most used first), then LGD places", () => {
    const list = mergeLocalities({
      offices: [{ name: "Loni", district: "Ghaziabad" }],
      saved: [{ name: "Shiv Vihar", count: 2 }, { name: "Indrapuri", count: 7 }],
      places: [["Mandola", "village"], ["Loni Nagar Palika", "urban"]],
    });
    assert.deepEqual(names(list), ["Loni", "Indrapuri", "Shiv Vihar", "Mandola", "Loni Nagar Palika"]);
    assert.deepEqual(
      list.map((item) => item.source),
      ["post_office", "saved", "saved", "village", "urban"]
    );
    assert.equal(list[0].district, "Ghaziabad");
    assert.equal(list[1].count, 7);
  });

  test("de-duplicated by case and spacing; counts of one name add up", () => {
    const list = mergeLocalities({
      offices: [{ name: "Loni" }],
      saved: [
        { name: "LONI", count: 9 }, // already a post office
        { name: "shiv  vihar", count: 2 },
        { name: "Shiv Vihar", count: 2 },
        { name: "Indrapuri", count: 3 },
        { name: "  ", count: 4 },
      ],
      places: [["shiv vihar", "village"], ["Indrapuri", "urban"]],
    });
    assert.deepEqual(names(list), ["Loni", "Shiv Vihar", "Indrapuri"]);
    assert.equal(list[1].count, 4);
    assert.equal(list[0].source, "post_office");
  });

  test("at most 200, post offices first", () => {
    const many = (prefix, n) => Array.from({ length: n }, (_, i) => `${prefix} ${String(i).padStart(3, "0")}`);
    const list = mergeLocalities({
      offices: many("Office", 150).map((name) => ({ name })),
      saved: many("Saved", 100).map((name) => ({ name, count: 1 })),
      places: many("Village", 100).map((name) => [name, "village"]),
    });
    assert.equal(LOCALITY_LIMIT, 200);
    assert.equal(list.length, 200);
    assert.equal(list.filter((item) => item.source === "post_office").length, 150);
    assert.equal(list.filter((item) => item.source === "saved").length, 50);
  });
});

describe("GET /organization/pincode/:pin/localities", () => {
  test("201102: its post offices, then what we saved for it", async () => {
    const result = await localitiesFor("201102", {
      directory: DIRECTORY,
      loadSaved: savedOf([{ name: "Loni Dehat", count: 5 }, { name: "Indrapuri", count: 2 }]),
    });
    assert.equal(result.pin, "201102");
    assert.equal(result.available, true);
    assert.deepEqual(names(result.localities), ["Ankur Vihar", "Loni", "Loni Dehat", "Indrapuri"]);
    assert.equal(result.localities[3].source, "saved");
  });

  test("the PIN is validated; the query gets the clean PIN", async () => {
    await assert.rejects(localitiesFor("4000", { directory: DIRECTORY, loadSaved: savedOf([]) }), (error) => error.statusCode === 400);
    await assert.rejects(localitiesFor("012345", { directory: DIRECTORY, loadSaved: savedOf([]) }), (error) => error.statusCode === 400);
    let asked;
    await localitiesFor(" 201 102 ", { directory: DIRECTORY, loadSaved: async (pin) => ((asked = pin), []) });
    assert.equal(asked, "201102");
  });

  test("no directory, or a PIN it doesn't have: saved localities only, not an error", async () => {
    const saved = savedOf([{ name: "Sector 62", count: 1 }]);
    const missing = await localitiesFor("201309", { directory: null, loadSaved: saved });
    assert.deepEqual(missing, { pin: "201309", available: false, localities: [{ name: "Sector 62", source: "saved", count: 1 }] });
    const unknown = await localitiesFor("999999", { directory: DIRECTORY, loadSaved: saved });
    assert.equal(unknown.available, true);
    assert.deepEqual(names(unknown.localities), ["Sector 62"]);
  });

  test("the saved localities come from one query over company addresses and locations", () => {
    const pipeline = savedLocalityPipeline("201102");
    // Each side starts with an equality on the PIN and a range on the
    // locality: the shape the { pin, locality } indexes serve.
    assert.deepEqual(pipeline[0], { $match: { pin: "201102", locality: { $gt: "" } } });
    const union = pipeline.find((stage) => stage.$unionWith).$unionWith;
    assert.equal(union.coll, Location.collection.name);
    assert.deepEqual(union.pipeline[0], { $match: { "address.postalCode": "201102", "address.locality": { $gt: "" } } });
    assert.deepEqual(pipeline.find((stage) => stage.$sort).$sort, { count: -1, _id: 1 });
    assert.deepEqual(pipeline.find((stage) => stage.$limit), { $limit: 200 });
  });

  test("indexes on CompanyAddress { pin, locality } and Location { address.postalCode, address.locality }", () => {
    const keys = (model) => model.schema.indexes().map(([fields]) => JSON.stringify(fields));
    assert.ok(keys(CompanyAddress).includes(JSON.stringify({ pin: 1, locality: 1 })));
    assert.ok(keys(Location).includes(JSON.stringify({ "address.postalCode": 1, "address.locality": 1 })));
    assert.ok(Location.schema.path("address.locality"), "locations can save a locality");
  });

  test("201102 with the installed directory, when present", async (t) => {
    setPincodeDirectory(null);
    if (!loadPincodeDirectory()) {
      t.skip("server/src/data/pincodes.json(.gz) is not installed");
      return;
    }
    const result = await localitiesFor("201102", { loadSaved: savedOf([{ name: "LONI", count: 4 }, { name: "Indrapuri", count: 1 }]) });
    const offices = result.localities.filter((item) => item.source === "post_office");
    assert.ok(offices.length > 1);
    assert.ok(offices.every((item) => item.district === "Ghaziabad"));
    // "LONI" is the Loni post office; Indrapuri follows the post offices.
    assert.equal(result.localities.filter((item) => item.name.toLowerCase() === "loni").length, 1);
    assert.deepEqual(result.localities[offices.length], { name: "Indrapuri", source: "saved", count: 1 });
  });
});

describe("LGD villages and urban areas (--lgd-csv)", () => {
  const VILLAGES = [
    { "State Name (In English)": "Uttar Pradesh", "Village Name (In English)": "MANDOLA", Pincode: "201102" },
    { "State Name (In English)": "Uttar Pradesh", "Village Name (In English)": "LONI", Pincode: "201102" }, // a post office
    { "State Name (In English)": "Uttar Pradesh", "Village Name (In English)": "Mandola", Pincode: "201102" }, // twice
    { "State Name (In English)": "Uttar Pradesh", "Village Name (In English)": "Somewhere", Pincode: "999999" },
  ];
  const URBAN = [{ "Local Body Name (In English)": "LONI NAGAR PALIKA PARISHAD", "Pin Code": "201102" }];

  test("columns are found by name", () => {
    assert.deepEqual(lgdColumns(Object.keys(VILLAGES[0])), { pin: "Pincode", name: "Village Name (In English)", kind: "village" });
    assert.deepEqual(lgdColumns(Object.keys(URBAN[0])), { pin: "Pin Code", name: "Local Body Name (In English)", kind: "urban" });
    assert.equal(lgdColumns(["State", "District"]), null);
  });

  test("added per PIN, once, after the post offices; unknown PINs skipped", () => {
    const index = addLgdPlaces(addLgdPlaces(DIRECTORY, VILLAGES, { file: "villages.csv" }), URBAN, { file: "urban.csv" });
    assert.deepEqual(index.pins["201102"].places, [["Loni Nagar Palika Parishad", "urban"], ["Mandola", "village"]]);
    assert.equal(index.pins["110001"].places, undefined);
    assert.deepEqual(
      index.source.lgd.map(({ file, kind, places, skipped }) => ({ file, kind, places, skipped })),
      [
        { file: "villages.csv", kind: "village", places: 1, skipped: 1 },
        { file: "urban.csv", kind: "urban", places: 1, skipped: 0 },
      ]
    );
    assert.match(index.source.lgd[0].url, /lgdirectory\.gov\.in/);
    assert.equal(DIRECTORY.pins["201102"].places, undefined, "the input index is not changed");
  });

  test("they are suggested last", async () => {
    const index = addLgdPlaces(DIRECTORY, VILLAGES);
    const result = await localitiesFor("201102", { directory: index, loadSaved: savedOf([{ name: "Indrapuri", count: 1 }]) });
    assert.deepEqual(names(result.localities), ["Ankur Vihar", "Loni", "Loni Dehat", "Indrapuri", "Mandola"]);
    assert.equal(result.localities.at(-1).source, "village");
  });

  test("a file without the columns is refused", () => {
    assert.throws(() => addLgdPlaces(DIRECTORY, [{ State: "UP", Name: "X" }], { file: "wrong.csv" }), /wrong\.csv: no PIN/);
  });

  test("no file, nothing added", () => {
    assert.equal(addLgdPlaces(DIRECTORY, []), DIRECTORY);
  });
});

describe("the Locality combobox", () => {
  const items = [
    { name: "Ankur Vihar", source: "post_office", district: "Ghaziabad" },
    { name: "Loni", source: "post_office", district: "Ghaziabad" },
    { name: "Loni Dehat", source: "post_office", district: "Ghaziabad" },
    { name: "Shiv Vihar", source: "saved", count: 3 },
    { name: "Behta Hazipur", source: "village" },
  ];

  test("every source has a label", () => {
    assert.deepEqual(LOCALITY_SOURCE_LABELS, { post_office: "Post office", saved: "Used before", village: "Village", urban: "Urban area" });
  });

  test("typing filters: name starts, then word starts, then contains; source order kept", () => {
    assert.deepEqual(names(filterLocalities(items, "vihar")), ["Ankur Vihar", "Shiv Vihar"]);
    assert.deepEqual(names(filterLocalities(items, "LONI")), ["Loni", "Loni Dehat"]);
    assert.deepEqual(names(filterLocalities(items, "hat")), ["Loni Dehat"]);
    assert.deepEqual(names(filterLocalities(items, "ha")), ["Behta Hazipur", "Ankur Vihar", "Loni Dehat", "Shiv Vihar"]);
    assert.deepEqual(names(filterLocalities(items, "  ")), names(items));
    assert.deepEqual(filterLocalities(items, "Sector 62"), [], "no match: the typed text is still the value");
  });

  test("a chosen district hides the other district's post offices only", () => {
    const delhi = [
      { name: "Janpath", source: "post_office", district: "New Delhi" },
      { name: "Connaught Place", source: "post_office", district: "Central Delhi" },
      { name: "Gole Market", source: "saved", count: 1 },
    ];
    assert.deepEqual(names(suggestionsForDistrict(delhi, "New Delhi")), ["Janpath", "Gole Market"]);
    assert.deepEqual(names(suggestionsForDistrict(delhi, "")), names(delhi));
    assert.deepEqual(names(suggestionsForDistrict(delhi, "Somewhere")), names(delhi));
  });

  test("before the suggestions arrive: the lookup's post offices", () => {
    assert.deepEqual(officeSuggestions({ offices: [{ name: "Loni", district: "Ghaziabad" }] }), [
      { name: "Loni", source: "post_office", district: "Ghaziabad" },
    ]);
    assert.deepEqual(officeSuggestions(null), []);
  });
});
