// Aadhaar input in the employee forms (same rules as the server's
// utils/aadhaar.js): the last 4 digits, a masked number, or a full number
// that is checked (Verhoeff) and immediately reduced to its last 4. Only
// the last 4 digits leave the browser.

import { isValidAadhaar } from "./ocr/verhoeff.js";

export const maskAadhaar = (last4) => (/^\d{4}$/.test(String(last4 || "")) ? `XXXX XXXX ${last4}` : "");

// -> { last4, error, full } (full: a valid full number was typed)
export const readAadhaarInput = (input) => {
  const raw = String(input ?? "").trim();
  if (!raw) return { last4: "", error: "", full: false };
  const compact = raw.replace(/[\s-]/g, "");
  if (/^\d{4}$/.test(compact)) return { last4: compact, error: "", full: false };
  if (/^[Xx*]{8}\d{4}$/.test(compact)) return { last4: compact.slice(-4), error: "", full: false };
  if (/^\d{12}$/.test(compact)) {
    return isValidAadhaar(compact)
      ? { last4: compact.slice(-4), error: "", full: true }
      : { last4: "", error: "This Aadhaar number isn't valid. Check the digits, or enter only the last 4.", full: false };
  }
  // Still typing a full number: not an error yet.
  if (/^\d{5,11}$/.test(compact)) return { last4: "", error: "Enter all 12 digits, or only the last 4.", full: false };
  return { last4: "", error: "Enter the last 4 digits of the Aadhaar number.", full: false };
};

// What the field shows after a change: a valid full number is replaced at
// once by its masked form, so it isn't kept even in the form state.
export const aadhaarFieldValue = (input) => {
  const read = readAadhaarInput(input);
  return read.full ? maskAadhaar(read.last4) : String(input ?? "");
};
