// Suggest document metadata (08 Documents) from OCR / PDF text: category,
// number, issue date and expiry date. Pure, so server/test runs it too.
// Values are suggestions only: the OCR review table shows them and nothing
// is used until the user applies them.

import { datesIn, findCin, findDateNear, findLlpin, findPan, findTan } from "./companyOcrExtract.js";
import { validateGstin } from "./companyValidators.js";
import { DIGIT_FOR_LETTER, ID_SHAPES, LETTER_FOR_DIGIT, findIds } from "./ocrIds.js";

const upper = (text) => String(text || "").toUpperCase().replace(/\s+/g, " ");

// Checked in order; the first category with a matching phrase wins.
const CATEGORY_RULES = [
  ["certificate_of_incorporation", [/CERTIFICATE OF INCORPORATION/]],
  ["gst_certificate", [/FORM GST REG-?0?6/, /GOODS AND SERVICES TAX/, /\bGSTIN\b/]],
  ["udyam_certificate", [/UDYAM REGISTRATION/, /\bUDYAM-[A-Z]{2}-\d{2}-\d{7}\b/]],
  ["moa", [/MEMORANDUM OF ASSOCIATION/]],
  ["aoa", [/ARTICLES OF ASSOCIATION/]],
  ["llp_agreement", [/LIMITED LIABILITY PARTNERSHIP AGREEMENT/, /\bLLP AGREEMENT\b/]],
  ["partnership_deed", [/PARTNERSHIP DEED/, /DEED OF PARTNERSHIP/]],
  ["esic_certificate", [/EMPLOYEES'? STATE INSURANCE/, /\bESIC\b/]],
  ["pf_certificate", [/EMPLOYEES'? PROVIDENT FUND/, /\bEPFO\b/]],
  ["pt_certificate", [/PROFESSION(?:AL)? TAX/, /\bPTRC\b/, /\bPTEC\b/]],
  ["shops_establishment", [/SHOPS? AND (?:COMMERCIAL )?ESTABLISHMENTS?/, /SHOPS? & ESTABLISHMENTS?/]],
  ["tan_certificate", [/TAX DEDUCTION AND COLLECTION ACCOUNT NUMBER/]],
  ["dsc", [/DIGITAL SIGNATURE CERTIFICATE/]],
  ["board_resolution", [/BOARD RESOLUTION/, /RESOLVED THAT/]],
  ["cancelled_cheque", [/\bCANCELLED\b/, /\bCHEQUE\b/]],
  ["pan_card", [/PERMANENT ACCOUNT NUMBER/, /INCOME TAX DEPARTMENT/]],
];

export const suggestCategory = (text) => {
  const source = upper(text);
  for (const [category, patterns] of CATEGORY_RULES) {
    if (patterns.some((pattern) => pattern.test(source))) return category;
  }
  return "";
};

// GSTINs whose checksum is valid first (OCR misreads usually break it).
// Look-alikes are repaired where the format needs a letter or digit (ocrIds.js).
// Characters 13 (entity number) and 15 (check) may be a letter or a digit,
// so a look-alike there can't be fixed from the format alone: try the
// swaps and keep a variant whose checksum is valid.
const SWAP = { ...LETTER_FOR_DIGIT, ...DIGIT_FOR_LETTER };
const gstinVariants = (value) => {
  const options = (char, allowed) => [char, SWAP[char]].filter((c) => c && allowed.test(c));
  const variants = [];
  for (const twelfth of options(value[12], /[1-9A-Z]/)) {
    for (const check of options(value[14], /[0-9A-Z]/)) {
      variants.push(value.slice(0, 12) + twelfth + value[13] + check);
    }
  }
  return variants;
};

export const findGstin = (text) => {
  const values = findIds(text, ID_SHAPES.GSTIN).map((candidate) => candidate.value);
  for (const value of values) {
    const valid = gstinVariants(value).find((variant) => validateGstin(variant).ok);
    if (valid) return valid;
  }
  return values[0] || "";
};

const findUdyam = (text) => findIds(text, ID_SHAPES.UDYAM)[0]?.value || "";
// ESIC codes are often printed in hyphenated groups.
const findEsic = (text) => findIds(text, ID_SHAPES.ESIC, { gap: "[\\s-]?" })[0]?.value || "";

// "Registration No.: ABC/123/2020" style numbers.
const findLabelledNumber = (text) => {
  const match = upper(text).match(
    /(?:REGISTRATION|REGN|CERTIFICATE|LICEN[CS]E|CODE|ESTABLISHMENT)\s*(?:NO|NUMBER|ID)\.?\s*[:-]?\s*([A-Z0-9][A-Z0-9/-]{4,30})/
  );
  return match ? match[1].replace(/[-/]+$/, "") : "";
};

const NUMBER_FINDERS = {
  certificate_of_incorporation: (text) => findCin(text) || findLlpin(text),
  gst_certificate: findGstin,
  udyam_certificate: findUdyam,
  pan_card: findPan,
  tan_certificate: findTan,
  esic_certificate: (text) => findEsic(text) || findLabelledNumber(text),
};

export const ISSUE_KEYWORDS = [
  "DATE OF ISSUE",
  "ISSUED ON",
  "DATE OF REGISTRATION",
  "REGISTRATION DATE",
  "DATE OF INCORPORATION",
  "INCORPORATED ON",
  "DATE OF LIABILITY",
  "VALID FROM",
  "EFFECTIVE FROM",
  "DATED",
];

export const EXPIRY_KEYWORDS = [
  "VALID UPTO",
  "VALID UP TO",
  "VALID TILL",
  "VALID UNTIL",
  "VALIDITY",
  "DATE OF EXPIRY",
  "EXPIRY DATE",
  "EXPIRES ON",
  "EXPIRY",
  "RENEWAL DUE",
];

export const extractDocumentFields = (text) => {
  const category = suggestCategory(text);
  const finder = NUMBER_FINDERS[category] || findLabelledNumber;

  let issuedOn = findDateNear(text, ISSUE_KEYWORDS);
  let expiresOn = findDateNear(text, EXPIRY_KEYWORDS);

  // A Certificate of Incorporation: the incorporation date is the issue date.
  if (!issuedOn && category === "certificate_of_incorporation") {
    issuedOn = findDateNear(text, ["INCORPORAT"], 160);
  }
  // Expiry before issue means the two were mixed up.
  if (issuedOn && expiresOn && expiresOn <= issuedOn) expiresOn = "";
  if (!issuedOn && !expiresOn) {
    // A single unlabelled date is most likely the issue date.
    const dates = datesIn(upper(text));
    if (dates.length === 1) issuedOn = dates[0].date;
  }

  const number = finder(text) || "";
  // The number isn't in the text as it stands: a look-alike was changed.
  const alnum = (value) => String(value || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  const numberRepaired = Boolean(number) && !alnum(text).includes(alnum(number));
  return { category, number, numberRepaired, issuedOn, expiresOn };
};
