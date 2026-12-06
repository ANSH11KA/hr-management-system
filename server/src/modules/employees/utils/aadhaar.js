// Aadhaar: only the last 4 digits are ever stored or returned.
//
// Accepted input (Create employee, the edit form, any API client):
//   ""                         no change / none
//   "1234"                     the last 4 digits
//   "XXXX XXXX 1234"           masked (X, x or *; spaces or dashes)
//   "2341 2341 2346"           a full number: checked (UIDAI format and
//                              Verhoeff check digit), then only its last
//                              4 digits are kept; the full number is
//                              never returned or written anywhere.

// Verhoeff tables (dihedral group D5).
const D = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [1, 2, 3, 4, 0, 6, 7, 8, 9, 5],
  [2, 3, 4, 0, 1, 7, 8, 9, 5, 6],
  [3, 4, 0, 1, 2, 8, 9, 5, 6, 7],
  [4, 0, 1, 2, 3, 9, 5, 6, 7, 8],
  [5, 9, 8, 7, 6, 0, 4, 3, 2, 1],
  [6, 5, 9, 8, 7, 1, 0, 4, 3, 2],
  [7, 6, 5, 9, 8, 2, 1, 0, 4, 3],
  [8, 7, 6, 5, 9, 3, 2, 1, 0, 4],
  [9, 8, 7, 6, 5, 4, 3, 2, 1, 0],
];
const P = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [1, 5, 7, 6, 2, 8, 3, 0, 9, 4],
  [5, 8, 0, 3, 7, 9, 6, 1, 4, 2],
  [8, 9, 1, 6, 0, 4, 3, 5, 2, 7],
  [9, 4, 5, 3, 1, 2, 6, 8, 7, 0],
  [4, 2, 8, 6, 5, 7, 3, 9, 0, 1],
  [2, 7, 9, 3, 8, 0, 6, 4, 1, 5],
  [7, 0, 4, 6, 9, 1, 3, 2, 5, 8],
];

export const verhoeffValid = (digits) => {
  if (!/^\d+$/.test(String(digits))) return false;
  let check = 0;
  String(digits)
    .split("")
    .reverse()
    .forEach((digit, index) => {
      check = D[check][P[index % 8][Number(digit)]];
    });
  return check === 0;
};

export const isValidAadhaar = (digits) => /^[2-9]\d{11}$/.test(String(digits)) && verhoeffValid(digits);

const INVALID = "This Aadhaar number isn't valid. Check the digits, or enter only the last 4.";

// -> { last4: "1234" | "", error: "" | message }
export const aadhaarLast4From = (input) => {
  const raw = typeof input === "string" || typeof input === "number" ? String(input).trim() : "";
  if (!raw) return { last4: "", error: "" };
  const compact = raw.replace(/[\s-]/g, "");

  if (/^\d{4}$/.test(compact)) return { last4: compact, error: "" };
  // Masked: 8 masking characters, then 4 digits.
  if (/^[Xx*]{8}\d{4}$/.test(compact)) return { last4: compact.slice(-4), error: "" };
  if (/^\d{12}$/.test(compact)) {
    return isValidAadhaar(compact) ? { last4: compact.slice(-4), error: "" } : { last4: "", error: INVALID };
  }
  return { last4: "", error: "Enter the last 4 digits of the Aadhaar number (or the full number to check it)." };
};

export const maskAadhaar = (last4) => (/^\d{4}$/.test(String(last4 || "")) ? `XXXX XXXX ${last4}` : "");

// The Aadhaar input of a personal object: aadhaarLast4, or the older
// aadhaarNumber key (the edit form and existing API clients send it).
// Moves it into aadhaarLast4 (still raw: resolved by aadhaarLast4From)
// and drops aadhaarNumber. Returns a new object.
export const moveAadhaarInput = (personal = {}) => {
  const result = { ...personal };
  const legacy = result.aadhaarNumber;
  delete result.aadhaarNumber;
  const hasLast4 = Object.prototype.hasOwnProperty.call(personal, "aadhaarLast4");
  if (legacy !== undefined && (!hasLast4 || !String(personal.aadhaarLast4 ?? "").trim())) {
    result.aadhaarLast4 = legacy;
  }
  return result;
};
