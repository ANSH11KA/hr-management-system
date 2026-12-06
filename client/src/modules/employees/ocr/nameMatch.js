// Fuzzy comparison of people's names across documents, and the identity
// cross-checks (Aadhaar vs PAN name and date of birth, cheque holder vs the
// employee's name). Pure.
//
// Names are compared as words, ignoring case, punctuation, titles and word
// order; an initial matches a word that starts with it ("R KUMAR" vs
// "RAJESH KUMAR"); one OCR slip per word is tolerated ("KUMR" ~ "KUMAR").

const TITLES = new Set(["MR", "MRS", "MS", "MISS", "DR", "SHRI", "SRI", "SMT", "KUMARI", "KU", "M/S", "MASTER"]);

export const nameWords = (name) =>
  String(name || "")
    .toUpperCase()
    .replace(/[^A-Z\s]/g, " ")
    .split(/\s+/)
    .filter((word) => word && !TITLES.has(word));

const editDistance = (a, b) => {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    let previous = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const current = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, previous + (a[i - 1] === b[j - 1] ? 0 : 1));
      previous = current;
    }
  }
  return row[b.length];
};

const wordsMatch = (a, b) => {
  if (a === b) return true;
  if (a.length === 1 || b.length === 1) return a[0] === b[0];
  const longest = Math.max(a.length, b.length);
  return longest >= 4 && editDistance(a, b) <= (longest >= 8 ? 2 : 1);
};

// { status: "match" | "mismatch" | "unknown", score 0..1 }
//   match: every word of the shorter name matches a different word of the
//          longer one, and at least one full (non-initial) word matches
export const compareNames = (left, right) => {
  const a = nameWords(left);
  const b = nameWords(right);
  if (!a.length || !b.length) return { status: "unknown", score: 0 };
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  const used = new Set();
  let matched = 0;
  let fullWords = 0;
  for (const word of short) {
    const at = long.findIndex((other, index) => !used.has(index) && wordsMatch(word, other));
    if (at === -1) continue;
    used.add(at);
    matched += 1;
    if (word.length > 1 && long[at].length > 1) fullWords += 1;
  }
  const score = matched / long.length;
  return { status: matched === short.length && fullWords > 0 ? "match" : "mismatch", score: Math.round(score * 100) / 100 };
};

// Dates: equal ISO dates match; when one side has only a year (some
// Aadhaar cards), the years are compared.
export const compareDob = ({ dob: leftDob, yearOfBirth: leftYear }, { dob: rightDob, yearOfBirth: rightYear }) => {
  if (leftDob && rightDob) return { status: leftDob === rightDob ? "match" : "mismatch" };
  const a = leftYear || (leftDob || "").slice(0, 4);
  const b = rightYear || (rightDob || "").slice(0, 4);
  if (!a || !b) return { status: "unknown" };
  return { status: a === b ? "match" : "mismatch", yearOnly: true };
};

const fullName = (personal = {}) => [personal.firstName, personal.middleName, personal.lastName].filter(Boolean).join(" ");

// The checks the Identity and Bank sections show as badges.
//   documents: { aadhaar: { name, dob, yearOfBirth }, pan: { name, dob }, cheque: { holderName } }
//   personal:  the form's personal section (employee name)
// -> [{ id, label, status: "match" | "mismatch" | "unknown", detail }]
export const identityCrossChecks = ({ aadhaar, pan, cheque } = {}, personal = {}) => {
  const checks = [];
  const employee = fullName(personal);

  if (aadhaar?.name && pan?.name) {
    const result = compareNames(aadhaar.name, pan.name);
    checks.push({ id: "aadhaar-pan-name", label: "Aadhaar name vs PAN name", status: result.status, detail: `${aadhaar.name} / ${pan.name}` });
  }
  if ((aadhaar?.dob || aadhaar?.yearOfBirth) && pan?.dob) {
    const result = compareDob(aadhaar, pan);
    checks.push({
      id: "aadhaar-pan-dob",
      label: result.yearOnly ? "Aadhaar year of birth vs PAN date of birth" : "Aadhaar vs PAN date of birth",
      status: result.status,
      detail: `${aadhaar.dob || aadhaar.yearOfBirth} / ${pan.dob}`,
    });
  }
  if (cheque?.holderName && employee) {
    const result = compareNames(cheque.holderName, employee);
    checks.push({ id: "cheque-employee-name", label: "Cheque holder vs employee name", status: result.status, detail: `${cheque.holderName} / ${employee}` });
  }
  return checks;
};
