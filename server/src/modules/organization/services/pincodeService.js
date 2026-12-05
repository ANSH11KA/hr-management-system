import { existsSync, readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { expandPinEntry } from "../utils/pincodeData.js";
import { validatePin } from "../utils/companyValidators.js";

// PIN -> state, districts and post offices, from the bundled Department of
// Posts directory (server/src/data/pincodes.json[.gz], built by
// scripts/buildPincodeData.js). Loaded into memory on first use. No calls
// to outside services.

const DATA_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../data");
const FILES = [path.join(DATA_DIR, "pincodes.json.gz"), path.join(DATA_DIR, "pincodes.json")];

let directory = null;

const httpError = (statusCode, message) => Object.assign(new Error(message), { statusCode });

export const loadPincodeDirectory = () => {
  if (directory) return directory;
  const file = FILES.find((candidate) => existsSync(candidate));
  if (!file) return null;
  const raw = readFileSync(file);
  directory = JSON.parse((file.endsWith(".gz") ? gunzipSync(raw) : raw).toString("utf8"));
  return directory;
};

// For tests: use an in-memory directory instead of the file.
export const setPincodeDirectory = (value) => {
  directory = value;
};

export const lookupPin = (input) => {
  const check = validatePin(input);
  if (!check.ok || !check.value) throw httpError(400, check.error || "Enter a 6-digit PIN code.");

  const data = loadPincodeDirectory();
  if (!data) throw httpError(503, "The PIN directory isn't installed on the server. Enter the address by hand.");

  const entry = data.pins?.[check.value];
  if (!entry) throw httpError(404, `No post offices found for PIN ${check.value}. Check it, or enter the address by hand.`);

  return { ...expandPinEntry(check.value, entry), source: { name: data.source?.name, datasetUpdated: data.source?.datasetUpdated } };
};
