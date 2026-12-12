// Pull Company Profile values out of OCR / PDF text (registration proof,
// usually the Certificate of Incorporation). Pure functions, so
// server/test can run them too.
//
// Every finder returns a string ("" when nothing was found). Values are
// candidates only: the OcrReviewTable validates them and the user decides.

import { ID_SHAPES, findIds, pickCandidate, pickPan } from "./ocrIds.js";

const MONTHS = {
  JANUARY: 1, JAN: 1, FEBRUARY: 2, FEB: 2, MARCH: 3, MAR: 3, APRIL: 4, APR: 4,
  MAY: 5, JUNE: 6, JUN: 6, JULY: 7, JUL: 7, AUGUST: 8, AUG: 8, SEPTEMBER: 9,
  SEPT: 9, SEP: 9, OCTOBER: 10, OCT: 10, NOVEMBER: 11, NOV: 11, DECEMBER: 12, DEC: 12,
};

const UNITS = {
  ONE: 1, FIRST: 1, TWO: 2, SECOND: 2, THREE: 3, THIRD: 3, FOUR: 4, FOURTH: 4,
  FIVE: 5, FIFTH: 5, SIX: 6, SIXTH: 6, SEVEN: 7, SEVENTH: 7, EIGHT: 8, EIGHTH: 8,
  NINE: 9, NINTH: 9, TEN: 10, TENTH: 10, ELEVEN: 11, ELEVENTH: 11, TWELVE: 12,
  TWELFTH: 12, THIRTEEN: 13, THIRTEENTH: 13, FOURTEEN: 14, FOURTEENTH: 14,
  FIFTEEN: 15, FIFTEENTH: 15, SIXTEEN: 16, SIXTEENTH: 16, SEVENTEEN: 17,
  SEVENTEENTH: 17, EIGHTEEN: 18, EIGHTEENTH: 18, NINETEEN: 19, NINETEENTH: 19,
};

const TENS = {
  TWENTY: 20, TWENTIETH: 20, THIRTY: 30, THIRTIETH: 30, FORTY: 40, FIFTY: 50,
  SIXTY: 60, SEVENTY: 70, EIGHTY: 80, NINETY: 90,
};

const pad = (n) => String(n).padStart(2, "0");

const toIsoDate = (year, month, day) => {
  if (!year || !month || !day) return "";
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return "";
  return `${year}-${pad(month)}-${pad(day)}`;
};

// "TWENTY FIFTH" -> 25, "NINETEEN UNDER THE" -> 19. Reads number words from
// the start and stops at the first other word.
const wordsToNumber = (phrase) => {
  const words = phrase.toUpperCase().replace(/-/g, " ").split(/\s+/).filter(Boolean);
  let total = 0;
  for (const word of words) {
    if (word === "AND") continue;
    if (TENS[word]) total += TENS[word];
    else if (UNITS[word]) total += UNITS[word];
    else break;
  }
  return total;
};

const upper = (text) => String(text || "").toUpperCase();

// IDs are found with ocrIds.js: spaces inside an ID are tolerated and
// O/0, I/L/1, S/5, B/8 and Z/2/7 are repaired where the format needs a
// letter or a digit. The *Candidate finders also say whether a character
// was repaired ({ value, repaired } or null).
const CIN_KEYWORDS = ["CORPORATE IDENTITY NUMBER", "CIN"];
const LLPIN_KEYWORDS = ["LLPIN", "LLP IDENTIFICATION NUMBER"];
const TAN_KEYWORDS = ["TAX DEDUCTION AND COLLECTION ACCOUNT NUMBER", "TAN"];

export const findCinCandidate = (text) => pickCandidate(text, findIds(text, ID_SHAPES.CIN), CIN_KEYWORDS);
export const findCin = (text) => findCinCandidate(text)?.value || "";

// CIN layout: L/U + 5-digit industry + 2-letter state + 4-digit year +
// 3-letter ownership code + 6-digit number, e.g. U72900MH2019PTC123456.
const CIN_PARTS = /^[LU]\d{5}[A-Z]{2}(\d{4})([A-Z]{3})\d{6}$/;

// Ownership code -> entity type value (companyOptions ENTITY_TYPES).
// Codes not listed here (FTC, GOI, SGC, ...) give no suggestion.
export const CIN_OWNERSHIP_TYPES = Object.freeze({
  PTC: "private_limited",
  PLC: "public_limited",
  OPC: "opc",
  NPL: "section8",
});

const cinParts = (cin) => String(cin || "").toUpperCase().replace(/\s+/g, "").match(CIN_PARTS);

// Entity type from the CIN's ownership code, or "" when it isn't a known one.
export const entityTypeFromCin = (cin) => CIN_OWNERSHIP_TYPES[cinParts(cin)?.[2]] || "";

// Year of incorporation encoded in the CIN, or null.
export const cinYear = (cin) => {
  const parts = cinParts(cin);
  return parts ? Number(parts[1]) : null;
};

// An LLPIN always has its hyphen in print; without one, "ABC1234" is too
// common a pattern to trust, so only hyphenated candidates count.
export const findLlpinCandidate = (text) =>
  pickCandidate(text, findIds(text, ID_SHAPES.LLPIN).filter((candidate) => candidate.raw.includes("-")), LLPIN_KEYWORDS);
export const findLlpin = (text) => findLlpinCandidate(text)?.value || "";

// A company's PAN: 4th letter C preferred; never the TAN (ocrIds pickPan).
export const findPanCandidate = (text) => pickPan(text, { prefer: "C" });
export const findPan = (text) => findPanCandidate(text)?.value || "";

export const findTanCandidate = (text) => pickCandidate(text, findIds(text, ID_SHAPES.TAN), TAN_KEYWORDS);
export const findTan = (text) => findTanCandidate(text)?.value || "";

export const findLegalName = (text) => {
  const flat = String(text || "").replace(/\s+/g, " ");
  const patterns = [
    /certify that\s+(.{3,200}?)\s+(?:is|has been)\s+(?:this day\s+)?incorporated/i,
    // Certificate pursuant to change of name: the new name.
    /name of the (?:company|llp) has been changed from\s+.{3,200}?\s+to\s+(.{3,200}?)\s+with effect/i,
    /name of (?:the )?(?:company|llp|entity|firm)\s*[:-]\s*(.{3,200}?)(?:\s{2,}|\s+(?:cin|llpin|date|registration)\b|$)/i,
  ];

  for (const pattern of patterns) {
    const match = flat.match(pattern);
    if (match) return match[1].replace(/^["'“]|["'”,.]$/g, "").trim();
  }
  return "";
};

// Numeric (25/06/2019), named month (25 June 2019, June 25, 2019) and the
// MCA certificate wording ("this Twenty fifth day of June Two thousand
// nineteen"). Prefers a date close after "incorporat".
const MONTH_NAMES = Object.keys(MONTHS).join("|");

// Number words a day or year can be written with.
const NUMBER_WORD = `(?:${[...Object.keys(TENS), ...Object.keys(UNITS)].sort((a, b) => b.length - a.length).join("|")})`;

// "TWO THOUSAND NINETEEN" -> 2019, "TWO THOUSAND AND FIVE" -> 2005,
// "ONE THOUSAND NINE HUNDRED AND NINETY NINE" -> 1999, else 0.
const yearFromWords = (phrase) => {
  const m = phrase.match(/^(TWO|ONE) THOUSAND(?: (NINE|EIGHT) HUNDRED)?(?: AND)?((?: [A-Z]+){0,2})/);
  if (!m) return 0;
  const base = m[1] === "TWO" ? 2000 : 1000 + (m[2] === "NINE" ? 900 : m[2] === "EIGHT" ? 800 : 0);
  return base + (m[3].trim() ? wordsToNumber(m[3]) : 0);
};

// Every date found in `source` (upper case, single spaces), first one first.
export const datesIn = (source) => {
  const monthNames = MONTH_NAMES;
  const finders = [
    (s) => {
      const m = s.match(/\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})\b/);
      return m ? { index: m.index, date: toIsoDate(+m[3], +m[2], +m[1]) } : null;
    },
    // 2019-06-25
    (s) => {
      const m = s.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
      return m ? { index: m.index, date: toIsoDate(+m[1], +m[2], +m[3]) } : null;
    },
    // 25-JUN-2019, 25-JUNE-19 is too short to trust
    (s) => {
      const m = s.match(new RegExp(`\\b(\\d{1,2})[-/ ](${monthNames})[-/ ,]+(\\d{4})\\b`));
      return m ? { index: m.index, date: toIsoDate(+m[3], MONTHS[m[2]], +m[1]) } : null;
    },
    (s) => {
      const m = s.match(new RegExp(`\\b(\\d{1,2})(?:ST|ND|RD|TH)?\\s+(?:DAY OF\\s+)?(${monthNames}),?\\s+(\\d{4})\\b`));
      return m ? { index: m.index, date: toIsoDate(+m[3], MONTHS[m[2]], +m[1]) } : null;
    },
    (s) => {
      const m = s.match(new RegExp(`\\b(${monthNames})\\s+(\\d{1,2})(?:ST|ND|RD|TH)?,?\\s+(\\d{4})\\b`));
      return m ? { index: m.index, date: toIsoDate(+m[3], MONTHS[m[1]], +m[2]) } : null;
    },
    // MCA wording: "(this) Twenty fifth day of June(,) Two thousand
    // nineteen", "Tenth day of February two thousand twenty".
    (s) => {
      const m = s.match(
        new RegExp(`\\b(${NUMBER_WORD}(?:[\\s-]+${NUMBER_WORD})?)\\s+DAY\\s+OF\\s+(${monthNames})[,.]?\\s+((?:TWO|ONE)\\s+THOUSAND(?:\\s+[A-Z]+){0,5})`)
      );
      if (!m) return null;
      const day = wordsToNumber(m[1]);
      const year = yearFromWords(m[3].replace(/\s+/g, " "));
      return { index: m.index, date: toIsoDate(year, MONTHS[m[2]], day) };
    },
  ];

  return finders
    .map((find) => find(source))
    .filter((result) => result?.date)
    .sort((a, b) => a.index - b.index);
};

const normaliseText = (text) => upper(String(text || "").replace(/\s+/g, " "));

// A certificate issued when the name changed: its date is the date of the
// change, not of incorporation.
export const isChangeOfNameCertificate = (text) =>
  /CHANGE OF NAME|NAME OF THE (?:COMPANY|LLP) HAS BEEN CHANGED/.test(normaliseText(text));

// Only a date tied to incorporation counts:
// - "incorporated on this Twenty fifth day of June Two thousand nineteen",
//   "Date of incorporation: 25/06/2019", "incorporated on 25-Jun-2019";
// - older certificates: "is this day incorporated ... Given under my hand
//   at Delhi this Fifth day of March ...": the date of issue.
// Any other date (signature, change of name, the Act's year) is ignored.
export const findIncorporationDate = (text) => {
  const near = findDateNear(text, ["DATE OF INCORPORATION", "INCORPORATION DATE", "INCORPORATED ON", "INCORPORATED WITH EFFECT FROM"], 120);
  if (near) return near;
  if (/(?:IS|HAS BEEN) THIS DAY INCORPORATED/.test(normaliseText(text))) return findDateNear(text, ["GIVEN UNDER MY HAND"], 120);
  // A numeric date right after any other "incorporat…" word.
  return findDateNear(text, ["INCORPORAT"], 40);
};

// Why a value is missing, for the review table ("" when it was found).
export const incorporationDateMissing = (text) =>
  findIncorporationDate(text)
    ? ""
    : isChangeOfNameCertificate(text)
      ? "This is a certificate for a change of name: it doesn't show the date of incorporation."
      : "The date of incorporation isn't on this document.";

// First date within `range` characters after any keyword (in keyword
// order), or "".
export const findDateNear = (text, keywords, range = 80) => {
  const source = normaliseText(text);
  for (const keyword of keywords) {
    let at = source.indexOf(keyword);
    while (at !== -1) {
      const start = at + keyword.length;
      const found = datesIn(source.slice(start, start + range));
      if (found.length) return found[0].date;
      at = source.indexOf(keyword, start);
    }
  }
  return "";
};

const PIN_CODE = /\b(\d{3})\s?(\d{3})\b/;

// Registered office address: the MCA certificate's "Mailing Address as per
// record available in Registrar of Companies office:" or a "registered
// office ... at" phrase. Cut after the PIN code; "" when there is no PIN,
// since a partial address is worse than none.
// Text that belongs to the certificate's wording, the signature or the
// Registrar's own address, never to the company's address.
const NOT_ADDRESS = /CERTIF|IDENTIFICATION NUMBER|IDENTITY NUMBER|REGISTRAR|INCORPORAT|COMPANIES ACT|WITH EFFECT|GIVEN UNDER|DIGITALLY SIGNED|POSTALCODE=|MINISTRY OF|\bROC\b|\bDN:/i;

// The text up to (and with) the first PIN, if it looks like an address.
const addressBefore = (segment, legalName) => {
  const pin = segment.match(PIN_CODE);
  if (!pin) return "";
  let address = segment.slice(0, pin.index + pin[0].length);
  // The MCA mailing address starts with the company name.
  if (legalName && address.toUpperCase().startsWith(legalName.toUpperCase())) address = address.slice(legalName.length);
  address = address
    .replace(/^[\s,.:-]+/, "")
    .replace(/\s*,(\s*,)+/g, ",")
    .trim();
  return address.length >= 10 && !NOT_ADDRESS.test(address) ? address : "";
};

// Registered office address, "" when the document doesn't give one:
// 1. right after "Mailing Address as per record available in Registrar of
//    Companies office:" or "registered office ... at";
// 2. a PDF's text layer often puts the labels and the values apart (the
//    MCA name-change certificate does): then the block that follows the
//    company's name and ends with a PIN.
// Cut after the PIN; a partial address without one is worse than none.
export const findRegisteredAddress = (text, legalName = findLegalName(text)) => {
  const flat = String(text || "").replace(/\s+/g, " ");
  const patterns = [
    /mailing address as per records? available in (?:the )?registrar of companies office\s*:?\s*(.{10,400})/i,
    /registered office(?: address)?(?: of the (?:company|llp))?\s*(?:is situated at|situated at|is at|:|-)\s*(.{10,400})/i,
  ];

  for (const pattern of patterns) {
    const match = flat.match(pattern);
    const address = match ? addressBefore(match[1], legalName) : "";
    if (address) return address;
  }

  if (legalName) {
    const upperFlat = flat.toUpperCase();
    const name = legalName.toUpperCase();
    for (let at = upperFlat.indexOf(name); at !== -1; at = upperFlat.indexOf(name, at + 1)) {
      const address = addressBefore(flat.slice(at + name.length, at + name.length + 300), "");
      if (address) return address;
    }
  }
  return "";
};

export const registeredAddressMissing = (text) =>
  findRegisteredAddress(text) ? "" : "The registered office address isn't on this document.";

// "Plot 5, MIDC, Andheri East, Mumbai, Maharashtra 400093, India"
//   -> { line1, line2, pin }. Lines are cut at a comma, each at most 200.
export const splitAddress = (address) => {
  const source = String(address || "").replace(/\s+/g, " ").trim();
  const pinMatch = source.match(PIN_CODE);
  const pin = pinMatch ? pinMatch[1] + pinMatch[2] : "";
  const body = (pinMatch ? source.slice(0, pinMatch.index) + source.slice(pinMatch.index + pinMatch[0].length) : source)
    .replace(/[\s,-]*\bindia\b[\s,.-]*$/i, "")
    .replace(/[\s,.-]+$/, "")
    .replace(/^[\s,.-]+/, "");

  if (body.length <= 120) return { line1: body, line2: "", pin };

  // Split at the comma closest to the middle.
  const middle = body.length / 2;
  let cut = -1;
  for (let at = body.indexOf(","); at !== -1; at = body.indexOf(",", at + 1)) {
    if (cut === -1 || Math.abs(at - middle) < Math.abs(cut - middle)) cut = at;
  }
  if (cut === -1) return { line1: body.slice(0, 200).trim(), line2: body.slice(200, 400).trim(), pin };
  return { line1: body.slice(0, cut).trim().slice(0, 200), line2: body.slice(cut + 1).trim().slice(0, 200), pin };
};

export const extractCompanyFields = (text) => {
  const legalName = findLegalName(text);
  const ids = {
    cin: findCinCandidate(text),
    llpin: findLlpinCandidate(text),
    pan: findPanCandidate(text),
    tan: findTanCandidate(text),
  };
  return {
    cin: ids.cin?.value || "",
    llpin: ids.llpin?.value || "",
    pan: ids.pan?.value || "",
    tan: ids.tan?.value || "",
    // IDs where a look-alike character was changed: shown with a warning
    // and not ticked by default.
    repaired: Object.fromEntries(Object.entries(ids).map(([field, candidate]) => [field, Boolean(candidate?.repaired)])),
    legalName,
    incorporationDate: findIncorporationDate(text),
    registeredAddress: findRegisteredAddress(text, legalName),
    // Why a value wasn't found, shown instead of leaving the row out.
    missing: {
      incorporationDate: incorporationDateMissing(text),
      registeredAddress: registeredAddressMissing(text),
    },
  };
};
