// Aadhaar values from OCR text: the fallback when the card has no readable
// QR. Pure.
//
// Only the last 4 digits of the number are ever returned. When a full
// 12-digit number is read, its Verhoeff checksum is checked (checksumValid)
// and the number itself is dropped; a masked number (XXXX XXXX 1234) gives
// the last 4 with checksumValid null.

import { isoFromDob } from "./aadhaarQr.js";
import { isValidAadhaar } from "./verhoeff.js";

const NOISE =
  /GOVERNMENT|GOVT|INDIA|UNIQUE|IDENTIFICATION|AUTHORITY|AADHAAR|AADHAR|ENROL|VID\b|DOWNLOAD|ISSUE|HELP|WWW|@|\d|MERA|PEHCHAAN|ADDRESS|DOB|BIRTH|MALE|FEMALE/i;

// OCR often reads digits as letters inside number groups.
const toDigits = (text) => text.replace(/[Oo]/g, "0").replace(/[Il|]/g, "1").replace(/[S]/g, "5").replace(/[B]/g, "8");

const lines = (text) =>
  String(text || "")
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean);

// { aadhaarLast4, checksumValid, masked } or null.
export const findAadhaarNumber = (text) => {
  const source = String(text || "");
  // Full numbers: 4-4-4 groups (spaces optional), not part of a longer number
  // (a 16-digit VID is skipped).
  const full = [...source.matchAll(/(?<![\dA-Z])(?<![\dOIlSB][ -])([\dOIlSB]{4})[ -]?([\dOIlSB]{4})[ -]?([\dOIlSB]{4})(?![ -]?[\dOIlSB])/g)]
    .map((match) => toDigits(match[1] + match[2] + match[3]))
    .filter((digits) => /^\d{12}$/.test(digits));
  const valid = full.find((digits) => isValidAadhaar(digits));
  if (valid) return { aadhaarLast4: valid.slice(-4), checksumValid: true, masked: false };

  const masked = source.match(/(?:[X*x]{4}[ -]?){2}(\d{4})(?!\d)/);
  if (masked) return { aadhaarLast4: masked[1], checksumValid: null, masked: true };

  if (full.length) return { aadhaarLast4: full[0].slice(-4), checksumValid: false, masked: false };
  return null;
};

const DOB_LINE = /(?:DOB|D\.O\.B|DATE OF BIRTH|जन्म तिथि)\s*[:/-]?\s*(\d{1,2}[/.-]\d{1,2}[/.-]\d{4})/i;
const YOB_LINE = /(?:YEAR OF BIRTH|YOB|जन्म वर्ष)\s*[:/-]?\s*(\d{4})/i;

export const findDob = (text) => {
  const match = String(text || "").match(DOB_LINE);
  return match ? isoFromDob(match[1]) : "";
};

export const findYearOfBirth = (text) => {
  const dob = findDob(text);
  if (dob) return dob.slice(0, 4);
  const match = String(text || "").match(YOB_LINE);
  return match ? match[1] : "";
};

export const findGender = (text) => {
  const source = String(text || "").toUpperCase();
  if (/\bFEMALE\b|महिला/.test(source)) return "Female";
  if (/\bMALE\b|पुरुष/.test(source)) return "Male";
  if (/\bTRANSGENDER\b/.test(source)) return "Transgender";
  return "";
};

const looksLikeName = (line) => {
  const latin = line.replace(/[^A-Za-z .']/g, "").trim();
  if (latin.length < 3 || latin.length !== line.trim().length) return false;
  if (NOISE.test(line)) return false;
  const words = latin.split(/\s+/);
  return words.length >= 1 && words.length <= 5 && words.every((word) => word.length >= 1);
};

// The English name: the last name-like line above the date of birth line
// (the card prints name, then DOB, then gender).
export const findName = (text) => {
  const all = lines(text);
  const dobAt = all.findIndex((line) => DOB_LINE.test(line) || YOB_LINE.test(line));
  const above = dobAt > 0 ? all.slice(Math.max(0, dobAt - 3), dobAt).reverse() : all;
  return above.find(looksLikeName) || "";
};

export const extractAadhaarFields = (text) => {
  const number = findAadhaarNumber(text);
  return {
    source: "ocr",
    aadhaarLast4: number?.aadhaarLast4 || "",
    checksumValid: number ? number.checksumValid : null,
    masked: Boolean(number?.masked),
    name: findName(text),
    dob: findDob(text),
    yearOfBirth: findYearOfBirth(text),
    gender: findGender(text),
  };
};
