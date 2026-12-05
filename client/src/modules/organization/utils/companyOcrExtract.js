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

export const extractCompanyFields = (text) => ({
  cin: findCin(text),
  llpin: findLlpin(text),
  pan: findPan(text),
  tan: findTan(text),
  legalName: findLegalName(text),
  incorporationDate: findIncorporationDate(text),
});
