import { existsSync, readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { expandPinEntry } from "../utils/pincodeData.js";
import { validatePin } from "../utils/companyValidators.js";
import { logger } from "../../../shared/utils/logger.js";

// PIN -> state, districts and post offices, from the bundled Department of
// Posts directory (server/src/data/pincodes.json[.gz], built by
// scripts/buildPincodeData.js). Loaded into memory on first use. No calls
// to outside services.

const DATA_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../data");
const FILES = [path.join(DATA_DIR, "pincodes.json.gz"), path.join(DATA_DIR, "pincodes.json")];

let directory = null;
let warnedMissing = false;

const httpError = (statusCode, message) => Object.assign(new Error(message), { statusCode });

export const loadPincodeDirectory = () => {
  if (directory) return directory;
  const file = FILES.find((candidate) => existsSync(candidate));
  if (!file) {
    // The lookup still answers { available: false }; say why in the server
    // log once, since nothing else points at the missing file.
    if (!warnedMissing) {
      warnedMissing = true;
      logger.warn(
        `PIN lookup: no directory at ${FILES.join(" or ")}. Addresses won't be filled from PIN codes. ` +
          "Build it with `npm run build:pincodes` (see src/scripts/buildPincodeData.js)."
      );
    }
    return null;
  }
  const raw = readFileSync(file);
  directory = JSON.parse((file.endsWith(".gz") ? gunzipSync(raw) : raw).toString("utf8"));
  return directory;
};

// For tests: use an in-memory directory instead of the file.
export const setPincodeDirectory = (value) => {
  directory = value;
};

// Lookup in a given directory (null: not installed). Pure.
//   installed, found  -> { available: true, pin, country, state, districts, offices, source }
//   not installed     -> { available: false, pin } (200, not an error: the
//                        form just asks for the address by hand)
//   invalid PIN       -> 400; unknown PIN -> 404
export const lookupPinIn = (data, input) => {
  const check = validatePin(input);
  if (!check.ok || !check.value) throw httpError(400, check.error || "Enter a 6-digit PIN code.");

  if (!data) return { available: false, pin: check.value };

  const entry = data.pins?.[check.value];
  if (!entry) throw httpError(404, `No post offices found for PIN ${check.value}. Check it, or enter the address by hand.`);

  return {
    available: true,
    ...expandPinEntry(check.value, entry),
    source: { name: data.source?.name, datasetUpdated: data.source?.datasetUpdated },
  };
};

export const lookupPin = (input) => lookupPinIn(loadPincodeDirectory(), input);
