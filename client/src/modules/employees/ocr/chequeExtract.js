// Cancelled cheque values from OCR text: account holder name, IFSC,
// account number, MICR. Pure.
//
// The account number read here is only a suggestion: the form makes HR
// type it again to confirm. The IFSC is then looked up (bank and branch).

const IFSC_PATTERN = /^[A-Z]{4}0[A-Z0-9]{6}$/;

export const ifscError = (ifsc) =>
  IFSC_PATTERN.test(String(ifsc || "").toUpperCase()) ? "" : "IFSC must be 4 letters, 0, then 6 letters or digits (e.g. HDFC0001234).";

export const micrError = (micr) => (/^\d{9}$/.test(String(micr || "")) ? "" : "MICR must be 9 digits.");

export const accountNumberError = (value) =>
  /^\d{9,18}$/.test(String(value || "")) ? "" : "Account number must be 9 to 18 digits.";

const lines = (text) =>
  String(text || "")
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean);

// OCR repairs: in the 5th place an O is a 0; in the last 6, O/0 is ambiguous
// and left as read except O -> 0 when the rest are digits.
export const findIfsc = (text) => {
  const source = String(text || "").toUpperCase();
  const candidates = [...source.matchAll(/(?<![A-Z0-9])([A-Z]{4})\s?([0O])\s?([A-Z0-9]{6})(?![A-Z0-9])/g)].map(
    (match) => {
      let tail = match[3];
      if (/^[\dO]+$/.test(tail)) tail = tail.replace(/O/g, "0");
      return { value: `${match[1]}0${tail}`, index: match.index };
    }
  );
  const labelled = source.search(/IFS\s?C?\s?(CODE)?/);
  const near = labelled >= 0 ? candidates.find((item) => item.index > labelled && item.index - labelled < 60) : null;
  return (near || candidates[0])?.value || "";
};

const digitsOnly = (value) => String(value || "").replace(/\D/g, "");

// The number after an account-number label ("A/c No", "Account No", "SB A/C").
export const findAccountNumber = (text) => {
  const source = String(text || "").toUpperCase();
  const label = /(?:A\s?\/\s?C|ACCOUNT|ACCT|A\/C)\s*(?:NO|NUMBER|#)?\.?\s*[:.-]?\s*([\d][\d -]{7,24}\d)/g;
  for (const match of source.matchAll(label)) {
    const digits = digitsOnly(match[1]);
    if (digits.length >= 9 && digits.length <= 18) return digits;
  }
  return "";
};

// The 9-digit MICR code: labelled "MICR", else on the MICR band at the
// bottom (the last lines), not the account number or cheque number.
export const findMicr = (text, accountNumber = "") => {
  const source = String(text || "").toUpperCase();
  const labelled = source.match(/MICR\s*(?:CODE)?\s*[:.-]?\s*(\d{9})(?!\d)/);
  if (labelled) return labelled[1];
  const bottom = lines(text).slice(-3).join(" ");
  const nine = [...bottom.matchAll(/(?<!\d)(\d{9})(?!\d)/g)].map((match) => match[1]).filter((value) => !accountNumber.includes(value));
  return nine[0] || "";
};

const NOT_HOLDER = /BANK|BRANCH|PAY|RUPEES|BEARER|ORDER|VALID|MONTHS|DATE|IFSC|MICR|ACCOUNT|A\/C|CHEQUE|SIGN|AUTHORI|PLEASE|ABOVE|\d/i;

// The printed account holder: the line just above "Authorised Signatory" /
// "Please sign above" (a "For" prefix is dropped), else the line after
// the account number.
export const findHolderName = (text) => {
  const all = lines(text);
  const clean = (line) =>
    String(line || "")
      .replace(/^FOR\s+/i, "")
      .replace(/[^A-Za-z .']/g, "")
      .replace(/\s+/g, " ")
      .trim();
  const ok = (line) => {
    const value = clean(line);
    return value.length >= 3 && !NOT_HOLDER.test(line.replace(/^FOR\s+/i, "")) && /^[A-Za-z]/.test(value);
  };

  const signAt = all.findIndex((line) => /AUTHORI[SZ]ED SIGNATOR|PLEASE SIGN ABOVE|SIGNATURE/i.test(line));
  if (signAt > 0) {
    for (let i = signAt - 1; i >= Math.max(0, signAt - 3); i -= 1) {
      if (ok(all[i])) return clean(all[i]).toUpperCase();
    }
  }
  const accountAt = all.findIndex((line) => /A\s?\/\s?C|ACCOUNT/i.test(line));
  if (accountAt >= 0) {
    for (let i = accountAt + 1; i <= Math.min(all.length - 1, accountAt + 2); i += 1) {
      if (ok(all[i])) return clean(all[i]).toUpperCase();
    }
  }
  return "";
};

export const extractChequeFields = (text) => {
  const accountNumber = findAccountNumber(text);
  return {
    holderName: findHolderName(text),
    ifsc: findIfsc(text),
    accountNumber,
    micr: findMicr(text, accountNumber),
  };
};
