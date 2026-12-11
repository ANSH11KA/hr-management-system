// Find identifiers (PAN, TAN, CIN, GSTIN, ...) in noisy OCR text. Pure; the
// server tests run it too.
//
// An ID is described by a shape:
//   @      a letter          #      a digit
//   *      letter or digit   [..]   a fixed character class, e.g. [LU]
//   anything else is a literal, e.g. "-"
//
// Matching is loose: single spaces inside the ID are allowed (OCR splits
// IDs), and in letter / digit positions the usual look-alikes are
// accepted. Each candidate is then repaired only where the shape needs
// it (a "0" in a letter position becomes "O", an "O" in a digit position
// becomes "0", ...) and must match the strict shape afterwards.

// Look-alikes, applied only where the shape needs the other kind, and the
// result must still match the ID's strict shape. Z: a 7 or 2 in a letter
// place becomes Z; a Z in a digit place becomes 2 (Z read for 2 is the
// common case; Z for 7 can't be told apart from it, so it isn't guessed).
export const LETTER_FOR_DIGIT = Object.freeze({ 0: "O", 1: "I", 2: "Z", 5: "S", 7: "Z", 8: "B" });
export const DIGIT_FOR_LETTER = Object.freeze({ O: "0", I: "1", L: "1", S: "5", B: "8", Z: "2" });

// A literal Z in a shape (GSTIN's 14th character) is often read as 2 or 7.
const LITERAL_LOOKALIKES = Object.freeze({ Z: "Z27" });

const escape = (char) => char.replace(/[.*+?^${}()|[\]\\/-]/g, "\\$&");

export const parseShape = (shape) => {
  const tokens = [];
  for (let i = 0; i < shape.length; i += 1) {
    const char = shape[i];
    if (char === "[") {
      const end = shape.indexOf("]", i);
      tokens.push({ kind: "set", cls: shape.slice(i, end + 1) });
      i = end;
    } else if (char === "@") tokens.push({ kind: "letter" });
    else if (char === "#") tokens.push({ kind: "digit" });
    else if (char === "*") tokens.push({ kind: "alnum" });
    else tokens.push({ kind: "literal", char });
  }
  return tokens;
};

const LOOSE = {
  letter: `[A-Z${Object.keys(LETTER_FOR_DIGIT).join("")}]`,
  digit: `[0-9${Object.keys(DIGIT_FOR_LETTER).join("")}]`,
  alnum: "[A-Z0-9]",
};
const STRICT = { letter: "[A-Z]", digit: "[0-9]", alnum: "[A-Z0-9]" };

const isSeparatorLiteral = (token) => token.kind === "literal" && /[-/.]/.test(token.char);

// Loose pattern source: tokens joined by `gap`; separator literals ("-")
// may be missing or surrounded by spaces.
const loosePattern = (tokens, gap) =>
  tokens
    .map((token) => {
      if (token.kind === "set") return token.cls;
      if (token.kind === "literal") {
        if (isSeparatorLiteral(token)) return `\\s?${escape(token.char)}?\\s?`;
        return LITERAL_LOOKALIKES[token.char] ? `[${LITERAL_LOOKALIKES[token.char]}]` : escape(token.char);
      }
      return LOOSE[token.kind];
    })
    .reduce((source, part, index) => {
      if (index === 0) return part;
      const previous = tokens[index - 1];
      const joinsSeparator = isSeparatorLiteral(previous) || isSeparatorLiteral(tokens[index]);
      return source + (joinsSeparator ? "" : gap) + part;
    }, "");

export const strictPattern = (shape) =>
  new RegExp(
    `^${parseShape(shape)
      .map((token) => (token.kind === "set" ? token.cls : token.kind === "literal" ? escape(token.char) : STRICT[token.kind]))
      .join("")}$`
  );

// Repair a loose match (spaces removed, separators restored). Returns
// { value, swaps }: value "" if it can't fit the shape; swaps: how many
// characters were changed for a look-alike.
const repair = (raw, shape) => {
  const tokens = parseShape(shape);
  const chars = String(raw).toUpperCase().replace(/\s+/g, "");
  let out = "";
  let i = 0;
  let swaps = 0;
  for (const token of tokens) {
    if (token.kind === "literal" && isSeparatorLiteral(token)) {
      if (chars[i] === token.char) i += 1;
      out += token.char;
      continue;
    }
    // Hyphens allowed between characters by a custom gap (e.g. ESIC
    // groups) aren't part of the ID.
    while (chars[i] === "-") i += 1;
    const char = chars[i];
    if (char === undefined) return { value: "", swaps };
    i += 1;
    let next = char;
    if (token.kind === "letter") next = LETTER_FOR_DIGIT[char] ?? char;
    else if (token.kind === "digit") next = DIGIT_FOR_LETTER[char] ?? char;
    else if (token.kind === "literal" && LITERAL_LOOKALIKES[token.char]?.includes(char)) next = token.char;
    if (next !== char) swaps += 1;
    out += next;
  }
  if (i !== chars.length) return { value: "", swaps };
  return { value: strictPattern(shape).test(out) ? out : "", swaps };
};

// The repaired ID, or "" if it can't fit the shape.
export const repairId = (raw, shape) => repair(raw, shape).value;

// Uppercase, and unify the dashes OCR produces.
export const normaliseOcrText = (text) =>
  String(text || "")
    .toUpperCase()
    .replace(/[‐-―−]/g, "-");

const cache = new Map();

// Every ID of this shape in `text`, in order: [{ value, index, raw, repaired }]
// (raw: the text as matched, before repair; repaired: a look-alike was
// changed, so the value needs a check against the document).
// Candidates may start at any word start, so a false match can't swallow
// the real ID that follows it.
//   options.gap: allowed between characters (default a single optional space)
export const findIds = (text, shape, { gap = "\\s?" } = {}) => {
  const source = normaliseOcrText(text);
  const key = `${shape}|${gap}`;
  if (!cache.has(key)) cache.set(key, new RegExp(`${loosePattern(parseShape(shape), gap)}(?![A-Z0-9])`, "y"));
  const sticky = cache.get(key);

  const found = [];
  const seen = new Set();
  for (let index = 0; index < source.length; index += 1) {
    if (index > 0 && /[A-Z0-9]/.test(source[index - 1])) continue; // word starts only
    sticky.lastIndex = index;
    const match = sticky.exec(source);
    if (!match) continue;
    const { value, swaps } = repair(match[0], shape);
    if (value && !seen.has(`${index}:${value}`)) {
      seen.add(`${index}:${value}`);
      found.push({ value, index, raw: match[0], repaired: swaps > 0 });
    }
  }
  return found;
};

// Where a keyword occurs as whole words ("PAN" not inside "COMPANY").
export const keywordPositions = (source, keyword) => {
  const pattern = new RegExp(`(?<![A-Z0-9])${escape(keyword).replace(/ /g, "\\s+")}(?![A-Z0-9])`, "g");
  return [...source.matchAll(pattern)].map((match) => match.index);
};

// Candidates within `range` characters after one of the keywords, for the
// first keyword that has any (keywords in order of preference).
export const candidatesNearKeyword = (text, candidates, keywords = [], range = 160) => {
  const source = normaliseOcrText(text);
  for (const keyword of keywords) {
    const near = candidates.filter((candidate) =>
      keywordPositions(source, keyword).some((at) => candidate.index > at && candidate.index - at < range)
    );
    if (near.length) return near;
  }
  return [];
};

// The candidate nearest after one of the keywords, else the first one;
// null if none.
export const pickCandidate = (text, candidates, keywords = [], range = 160) =>
  candidatesNearKeyword(text, candidates, keywords, range)[0] || candidates[0] || null;

// The same, as the value ("" if none).
export const pickNearKeyword = (text, candidates, keywords = [], range = 160) =>
  pickCandidate(text, candidates, keywords, range)?.value || "";

// PAN candidates that can be trusted as a PAN:
//   - never one on the TAN's line (the nearest ID keyword before it on its
//     line is TAN, or the line names a TAN and no PAN);
//   - near a PAN keyword first; otherwise only a candidate that isn't also
//     read as a TAN at the same place: no falling back to another ID;
//   - prefer: the 4th letter wanted (C for a company, P for a person).
// Returns the candidate ({ value, repaired, ... }) or null.
const PAN_KEYWORDS = ["PERMANENT ACCOUNT NUMBER", "PAN"];
const TAN_KEYWORDS = ["TAX DEDUCTION AND COLLECTION ACCOUNT NUMBER", "TAN"];

const onTanLine = (source, index) => {
  const start = source.lastIndexOf("\n", index - 1) + 1;
  const endAt = source.indexOf("\n", index);
  const line = source.slice(start, endAt === -1 ? source.length : endAt);
  const at = index - start;
  const last = (keywords) => Math.max(-1, ...keywords.flatMap((keyword) => keywordPositions(line, keyword)).filter((p) => p < at));
  const pan = last(PAN_KEYWORDS);
  const tan = last(TAN_KEYWORDS);
  if (pan !== -1 || tan !== -1) return tan > pan;
  const has = (keywords) => keywords.some((keyword) => keywordPositions(line, keyword).length);
  return has(TAN_KEYWORDS) && !has(PAN_KEYWORDS);
};

export const pickPan = (text, { prefer = "" } = {}) => {
  const source = normaliseOcrText(text);
  const tans = findIds(text, ID_SHAPES.TAN);
  const candidates = findIds(text, ID_SHAPES.PAN).filter((candidate) => !onTanLine(source, candidate.index));
  const near = candidatesNearKeyword(text, candidates, PAN_KEYWORDS);
  const pool = near.length ? near : candidates.filter((candidate) => !tans.some((tan) => tan.index === candidate.index));
  return (prefer && pool.find((candidate) => candidate.value[3] === prefer)) || pool[0] || null;
};

// Shapes of the IDs the Company Profile reads.
export const ID_SHAPES = Object.freeze({
  PAN: "@@@@@####@",
  TAN: "@@@@#####@",
  CIN: "[LU]#####@@####@@@######",
  LLPIN: "@@@-####",
  GSTIN: "##@@@@@####@[1-9A-Z]Z[0-9A-Z]",
  UDYAM: "UDYAM-@@-##-#######",
  ESIC: "#################",
});
