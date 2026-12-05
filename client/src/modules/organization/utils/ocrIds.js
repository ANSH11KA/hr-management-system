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

// Look-alikes, applied only where the shape needs the other kind.
export const LETTER_FOR_DIGIT = Object.freeze({ 0: "O", 1: "I", 5: "S", 8: "B" });
export const DIGIT_FOR_LETTER = Object.freeze({ O: "0", I: "1", L: "1", S: "5", B: "8" });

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
      if (token.kind === "literal") return isSeparatorLiteral(token) ? `\\s?${escape(token.char)}?\\s?` : escape(token.char);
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

// Repair a loose match (spaces removed, separators restored). Returns ""
// if it can't fit the shape.
export const repairId = (raw, shape) => {
  const tokens = parseShape(shape);
  const chars = String(raw).toUpperCase().replace(/\s+/g, "");
  let out = "";
  let i = 0;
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
    if (char === undefined) return "";
    i += 1;
    if (token.kind === "letter") out += LETTER_FOR_DIGIT[char] ?? char;
    else if (token.kind === "digit") out += DIGIT_FOR_LETTER[char] ?? char;
    else out += char;
  }
  if (i !== chars.length) return "";
  return strictPattern(shape).test(out) ? out : "";
};

// Uppercase, and unify the dashes OCR produces.
export const normaliseOcrText = (text) =>
  String(text || "")
    .toUpperCase()
    .replace(/[‐-―−]/g, "-");

const cache = new Map();

// Every ID of this shape in `text`, in order: [{ value, index, raw }]
// (raw: the text as matched, before repair).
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
    const value = repairId(match[0], shape);
    if (value && !seen.has(`${index}:${value}`)) {
      seen.add(`${index}:${value}`);
      found.push({ value, index, raw: match[0] });
    }
  }
  return found;
};

// The candidate nearest after one of the keywords (within `range`
// characters, keywords tried in order), else the first one. "" if none.
export const pickNearKeyword = (text, candidates, keywords = [], range = 160) => {
  if (!candidates.length) return "";
  const source = normaliseOcrText(text);
  for (const keyword of keywords) {
    const at = source.indexOf(keyword);
    if (at === -1) continue;
    const after = candidates.find((candidate) => candidate.index > at && candidate.index - at < range);
    if (after) return after.value;
  }
  return candidates[0].value;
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
