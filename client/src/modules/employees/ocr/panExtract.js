// PAN card values from OCR text: PAN, name, father's name, date of birth.
// Pure.
//
// Two card layouts:
//   new (2018+): labelled lines "Name", "Father's Name", "Date of Birth"
//                with the value on the next line (or after a colon)
//   old:         under "INCOME TAX DEPARTMENT / GOVT. OF INDIA": name,
//                father's name and date of birth on consecutive lines
// An employee's PAN must be an individual's: 4th letter P.

import { isoFromDob } from "./aadhaarQr.js";
import { pickPan } from "../../organization/utils/ocrIds.js";

export const PAN_PATTERN = /^[A-Z]{5}\d{4}[A-Z]$/;

// "" when valid, else the reason.
export const panError = (pan) => {
  const value = String(pan || "").toUpperCase();
  if (!PAN_PATTERN.test(value)) return "PAN must be 5 letters, 4 digits and a letter (e.g. ABCPE1234F).";
  if (value[3] !== "P") return "This PAN isn't an individual's (the 4th letter must be P).";
  return "";
};

// A person's PAN: 4th letter P preferred; never the TAN (ocrIds pickPan).
export const findPanCandidate = (text) => pickPan(text, { prefer: "P" });
export const findPanNumber = (text) => findPanCandidate(text)?.value || "";

const lines = (text) =>
  String(text || "")
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean);

const NOT_NAME = /INCOME|TAX|DEPARTMENT|GOVT|GOVERNMENT|INDIA|PERMANENT|ACCOUNT|NUMBER|CARD|SIGNATURE|DATE|BIRTH|NAME/i;

// A person's name line: letters, spaces and dots only (after dropping a
// Hindi label before a slash).
const nameValue = (line) => {
  const value = String(line || "").split("/").pop().replace(/^[:\s-]+/, "").trim();
  if (!/^[A-Za-z][A-Za-z .']{1,60}$/.test(value)) return "";
  if (NOT_NAME.test(value)) return "";
  return value.toUpperCase().replace(/\s+/g, " ");
};

const valueAfterLabel = (all, label) => {
  for (let i = 0; i < all.length; i += 1) {
    const match = all[i].match(label);
    if (!match) continue;
    const inline = nameValue(all[i].slice(match.index + match[0].length));
    if (inline) return inline;
    const next = nameValue(all[i + 1]);
    if (next) return next;
  }
  return "";
};

const FATHER_LABEL = /FATHER'?S?\s*NAME|पिता का नाम/i;
const NAME_LABEL = /(?:^|\/|\b)NAME\b|^नाम/i;

export const findPanDob = (text) => {
  const match = String(text || "").match(/(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})/);
  return match ? isoFromDob(`${match[1]}/${match[2]}/${match[3]}`) : "";
};

export const extractPanFields = (text) => {
  const all = lines(text);
  const found = findPanCandidate(text);
  const pan = found?.value || "";

  // "Name" label: search without the "Father's Name" lines.
  let name = valueAfterLabel(
    all.filter((line) => !FATHER_LABEL.test(line)),
    NAME_LABEL
  );
  let fatherName = valueAfterLabel(all, FATHER_LABEL);
  if (name && name === fatherName) name = "";

  // Old layout: the first two name lines after the department heading.
  if (!name || !fatherName) {
    const headingAt = all.findIndex((line) => /GOVT|GOVERNMENT|INCOME TAX/i.test(line));
    const names = all.slice(headingAt + 1).map(nameValue).filter(Boolean);
    if (!name) name = names[0] || "";
    if (!fatherName) fatherName = names.find((value) => value !== name) || "";
  }

  return {
    pan,
    panError: pan ? panError(pan) : "",
    // A look-alike was changed (e.g. 7 -> Z): the form asks HR to check it.
    panRepaired: Boolean(found?.repaired),
    name,
    fatherName,
    dob: findPanDob(text),
  };
};
