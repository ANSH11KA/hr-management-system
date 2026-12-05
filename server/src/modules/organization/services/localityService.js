import CompanyAddress from "../models/CompanyAddress.js";
import Location from "../models/Location.js";
import { expandPinEntry } from "../utils/pincodeData.js";
import { validatePin } from "../utils/companyValidators.js";
import { loadPincodeDirectory } from "./pincodeService.js";

// Locality suggestions for a PIN (GET /organization/pincode/:pin/localities),
// in this order:
//   1. post offices of the PIN (bundled directory)        source "post_office"
//   2. localities already saved for the PIN in our data   source "saved"
//      (company addresses, locations), most used first
//   3. LGD villages and urban areas, when the directory    source "village" / "urban"
//      was built with --lgd-csv
// A name is listed once (case and spacing ignored), under its first source.
// Employee addresses are not included yet: they keep a separate pincode
// field and no locality.

export const LOCALITY_LIMIT = 200;

const httpError = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const tidy = (name) => String(name ?? "").trim().replace(/\s+/g, " ");
const keyOf = (name) => tidy(name).toLowerCase();

// One aggregation over CompanyAddress with Location unioned in. Each side
// starts with an equality match on the PIN and a range on the locality, so
// it runs on the { pin, locality } / { address.postalCode,
// address.locality } indexes.
export const savedLocalityPipeline = (pin, limit = LOCALITY_LIMIT) => [
  { $match: { pin, locality: { $gt: "" } } },
  { $project: { _id: 0, locality: 1 } },
  {
    $unionWith: {
      coll: Location.collection.name,
      pipeline: [
        { $match: { "address.postalCode": pin, "address.locality": { $gt: "" } } },
        { $project: { _id: 0, locality: "$address.locality" } },
      ],
    },
  },
  // Count each spelling, then fold spellings of one name together, keeping
  // the most used spelling ($first after sorting by its count).
  { $group: { _id: { $trim: { input: "$locality" } }, count: { $sum: 1 } } },
  { $sort: { count: -1, _id: 1 } },
  { $group: { _id: { $toLower: "$_id" }, name: { $first: "$_id" }, count: { $sum: "$count" } } },
  { $sort: { count: -1, _id: 1 } },
  { $limit: limit },
  { $project: { _id: 0, name: 1, count: 1 } },
];

const loadSavedLocalities = (pin) => CompanyAddress.aggregate(savedLocalityPipeline(pin));

// Pure. offices: [{ name, district }]; saved: [{ name, count }];
// places: [[name, "village" | "urban"]].
export const mergeLocalities = ({ offices = [], saved = [], places = [], limit = LOCALITY_LIMIT }) => {
  const out = [];
  const seen = new Set();
  const add = (item) => {
    const key = keyOf(item.name);
    if (!key || seen.has(key) || out.length >= limit) return;
    seen.add(key);
    out.push({ ...item, name: tidy(item.name) });
  };

  for (const office of offices) add({ name: office.name, source: "post_office", district: office.district || "" });

  // Spellings that differ only in spacing were grouped apart by the
  // database; add their counts up here.
  const savedByKey = new Map();
  for (const { name, count } of saved) {
    const key = keyOf(name);
    if (!key) continue;
    const uses = count || 1;
    const entry = savedByKey.get(key);
    if (!entry) {
      savedByKey.set(key, { name: tidy(name), count: uses, best: uses });
      continue;
    }
    entry.count += uses;
    // Show the most used spelling; on a tie, one with capitals.
    if (uses > entry.best || (uses === entry.best && !/[A-Z]/.test(entry.name) && /[A-Z]/.test(name))) {
      entry.name = tidy(name);
      entry.best = uses;
    }
  }
  const savedSorted = [...savedByKey.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  for (const { name, count } of savedSorted) add({ name, source: "saved", count });

  for (const [name, kind] of places) add({ name, source: kind === "urban" ? "urban" : "village" });
  return out;
};

// { pin, available, localities }. available: whether the PIN directory is
// installed (saved localities are listed either way). An unknown PIN is
// not an error here: saved localities may still exist for it.
export const localitiesFor = async (input, { directory = loadPincodeDirectory(), loadSaved = loadSavedLocalities } = {}) => {
  const check = validatePin(input);
  if (!check.ok || !check.value) throw httpError(400, check.error || "Enter a 6-digit PIN code.");
  const pin = check.value;

  const entry = directory?.pins?.[pin];
  const saved = await loadSaved(pin);
  return {
    pin,
    available: Boolean(directory),
    localities: mergeLocalities({ offices: entry ? expandPinEntry(pin, entry).offices : [], saved, places: entry?.places || [] }),
  };
};
