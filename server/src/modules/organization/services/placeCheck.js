import { RULES, withLabel } from "../../../shared/validation/fieldRules.js";
import { loadPincodeDirectory } from "./pincodeService.js";

// Place fields of an address (country, state, district, locality, city):
// the shared "place" rule (letters, spaces and . ' - ( ) & , only), except
// names that come from the PIN's entry in the bundled Department of Posts
// directory, which are accepted as they are. A few contain digits
// ("R K Puram Sect12", the district "24 Paraganas North").

export const PLACE_FIELDS = Object.freeze(["country", "state", "district", "locality", "city"]);
export const PLACE_LABELS = Object.freeze({ country: "Country", state: "State", district: "District", locality: "Locality", city: "City" });

const key = (text) => String(text ?? "").trim().toUpperCase();

// Names the directory gives for this PIN (upper case), empty when the PIN
// isn't valid or the directory isn't installed. directory: for tests.
export const directoryNames = (pin, directory = loadPincodeDirectory()) => {
  const entry = directory?.pins?.[String(pin ?? "").trim()];
  if (!entry) return new Set();
  return new Set([entry.state, ...(entry.districts || []), ...(entry.offices || []).map(([name]) => name)].filter(Boolean).map(key));
};

// "" or the message for one place field.
export const placeError = (field, value, names = new Set()) => {
  const text = String(value ?? "").trim();
  if (!text || names.has(key(text))) return "";
  return withLabel(RULES.place, PLACE_LABELS[field] || "This").check(text);
};

// Messages for every place field of `address`, keyed by field.
export const placeErrors = (address = {}, { directory } = {}) => {
  const names = directory === undefined ? directoryNames(address.pin) : directoryNames(address.pin, directory);
  const errors = {};
  for (const field of PLACE_FIELDS) {
    const message = placeError(field, address[field], names);
    if (message) errors[field] = message;
  }
  return errors;
};
