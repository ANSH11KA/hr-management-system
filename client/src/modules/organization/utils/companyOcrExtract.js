// Pull Company Profile values out of OCR / PDF text (registration proof,
// usually the Certificate of Incorporation). Pure functions, no imports
// besides the shared validators, so server/test can run them too.
//
// Every finder returns a string ("" when nothing was found). Values are
// candidates only: the OcrReviewTable validates them and the user decides.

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

// Nearest match of `pattern` after any of the keywords, else the first match.
const preferAfterKeyword = (text, pattern, keywords) => {
  const source = upper(text);
  const global = new RegExp(pattern.source, "g");
  const matches = [...source.matchAll(global)];
  if (matches.length === 0) return null;

  for (const keyword of keywords) {
    const at = source.indexOf(keyword);
    if (at === -1) continue;
    const after = matches.find((match) => match.index > at && match.index - at < 160);
    if (after) return after;
  }

  return matches[0];
};

export const findCin = (text) => {
  const match = upper(text).match(/\b([LU])\s?(\d{5})\s?([A-Z]{2})\s?(\d{4})\s?([A-Z]{3})\s?(\d{6})\b/);
  return match ? match.slice(1).join("") : "";
};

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

export const findLlpin = (text) => {
  const match = preferAfterKeyword(text, /\b([A-Z]{3})\s?-\s?(\d{4})\b/, ["LLPIN", "LLP IDENTIFICATION NUMBER"]);
  return match ? `${match[1]}-${match[2]}` : "";
};

export const findPan = (text) => {
  const match = preferAfterKeyword(text, /\b[A-Z]{5}\d{4}[A-Z]\b/, ["PERMANENT ACCOUNT NUMBER", "PAN"]);
  return match ? match[0] : "";
};

export const findTan = (text) => {
  const match = preferAfterKeyword(text, /\b[A-Z]{4}\d{5}[A-Z]\b/, ["TAX DEDUCTION AND COLLECTION ACCOUNT NUMBER", "TAN"]);
  return match ? match[0] : "";
};

export const findLegalName = (text) => {
  const flat = String(text || "").replace(/\s+/g, " ");
  const patterns = [
    /certify that\s+(.{3,200}?)\s+(?:is|has been)\s+(?:this day\s+)?incorporated/i,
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

// Every date found in `source` (upper case, single spaces), first one first.
export const datesIn = (source) => {
  const monthNames = MONTH_NAMES;
  const finders = [
    (s) => {
      const m = s.match(/\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})\b/);
      return m ? { index: m.index, date: toIsoDate(+m[3], +m[2], +m[1]) } : null;
    },
    (s) => {
      const m = s.match(new RegExp(`\\b(\\d{1,2})(?:ST|ND|RD|TH)?\\s+(?:DAY OF\\s+)?(${monthNames}),?\\s+(\\d{4})\\b`));
      return m ? { index: m.index, date: toIsoDate(+m[3], MONTHS[m[2]], +m[1]) } : null;
    },
    (s) => {
      const m = s.match(new RegExp(`\\b(${monthNames})\\s+(\\d{1,2})(?:ST|ND|RD|TH)?,?\\s+(\\d{4})\\b`));
      return m ? { index: m.index, date: toIsoDate(+m[3], MONTHS[m[1]], +m[2]) } : null;
    },
    (s) => {
      const m = s.match(
        new RegExp(`THIS\\s+([A-Z -]+?)\\s+DAY OF\\s+(${monthNames})\\s+TWO THOUSAND(?:\\s+AND)?((?:\\s+[A-Z-]+){0,2})`)
      );
      if (!m) return null;
      const day = wordsToNumber(m[1]);
      const yearTail = m[3].trim() ? wordsToNumber(m[3]) : 0;
      return { index: m.index, date: toIsoDate(2000 + yearTail, MONTHS[m[2]], day) };
    },
  ];

  return finders
    .map((find) => find(source))
    .filter((result) => result?.date)
    .sort((a, b) => a.index - b.index);
};

const normaliseText = (text) => upper(String(text || "").replace(/\s+/g, " "));

export const findIncorporationDate = (text) => {
  const source = normaliseText(text);
  const keywordAt = source.indexOf("INCORPORAT");
  const windows = keywordAt >= 0 ? [source.slice(keywordAt), source] : [source];

  for (const window of windows) {
    const found = datesIn(window);
    if (found.length) return found[0].date;
  }

  return "";
};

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
export const findRegisteredAddress = (text, legalName = findLegalName(text)) => {
  const flat = String(text || "").replace(/\s+/g, " ");
  const patterns = [
    /mailing address as per records? available in (?:the )?registrar of companies office\s*:?\s*(.{10,400})/i,
    /registered office(?: address)?(?: of the (?:company|llp))?\s*(?:is situated at|situated at|is at|:|-)\s*(.{10,400})/i,
  ];

  for (const pattern of patterns) {
    const match = flat.match(pattern);
    if (!match) continue;
    const pin = match[1].match(PIN_CODE);
    if (!pin) continue;
    let address = match[1].slice(0, pin.index + pin[0].length);
    // The MCA mailing address starts with the company name.
    if (legalName && address.toUpperCase().startsWith(legalName.toUpperCase())) {
      address = address.slice(legalName.length);
    }
    address = address.replace(/^[\s,.:-]+/, "").trim();
    if (address.length >= 10) return address;
  }
  return "";
};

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
  return {
    cin: findCin(text),
    llpin: findLlpin(text),
    pan: findPan(text),
    tan: findTan(text),
    legalName,
    incorporationDate: findIncorporationDate(text),
    registeredAddress: findRegisteredAddress(text, legalName),
  };
};
