// Aadhaar QR codes, decoded in the browser. Pure apart from the
// DecompressionStream web API (also in Node 18+, so tests run it).
//
// Secure QR (UIDAI "Secure QR Code" specification, 2018 onwards; V2+ add a
// version field): the QR holds one big decimal number.
//   1. decimal string -> big integer -> big-endian bytes
//   2. GZIP-decompress the bytes
//   3. the result is fields separated by byte 255: [version "V2"...,]
//      email/mobile indicator, reference id, name, date of birth (DD-MM-YYYY),
//      gender, care of, district, landmark, house, location, pincode,
//      post office, state, street, sub-district, VTC, [V2+: last 4 of mobile],
//      then binary data (photo, hashes, signature) that is not read here.
//   The reference id starts with the last 4 digits of the Aadhaar number
//   followed by a timestamp; the QR never holds the full number.
//   The digital signature is not verified here (that needs UIDAI's
//   certificate); values are suggestions for HR to review.
//
// Old printed QR (before 2018): XML <PrintLetterBarcodeData uid="…" …/>.
// It holds the full number: only its last 4 digits are kept, after the
// Verhoeff check, and the full number is dropped.
//
// Results never contain a full Aadhaar number.

import { isValidAadhaar } from "./verhoeff.js";

const DELIMITER = 255;
const TEXT_FIELDS = [
  "emailMobileIndicator",
  "referenceId",
  "name",
  "dob",
  "gender",
  "careOf",
  "district",
  "landmark",
  "house",
  "location",
  "pincode",
  "postOffice",
  "state",
  "street",
  "subDistrict",
  "vtc",
  "mobileLast4",
];

const GENDERS = { M: "Male", F: "Female", T: "Transgender", MALE: "Male", FEMALE: "Female", TRANSGENDER: "Transgender" };

// "DD-MM-YYYY" / "DD/MM/YYYY" / "YYYY-MM-DD" -> "YYYY-MM-DD" ("" if invalid).
export const isoFromDob = (value) => {
  const text = String(value || "").trim();
  let match = text.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  let year;
  let month;
  let day;
  if (match) [, day, month, year] = match.map(Number);
  else if ((match = text.match(/^(\d{4})-(\d{2})-(\d{2})$/))) [, year, month, day] = match.map(Number);
  else return "";
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return "";
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
};

// Decimal string -> big-endian bytes.
export const decimalToBytes = (decimal) => {
  let hex = BigInt(decimal).toString(16);
  if (hex.length % 2) hex = `0${hex}`;
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i += 1) bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return bytes;
};

const decompressWith = async (bytes, format) => {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream(format));
  return new Uint8Array(await new Response(stream).arrayBuffer());
};

// GZIP (as specified); zlib "deflate" as a fallback for odd encoders.
export const decompress = async (bytes) => {
  try {
    return await decompressWith(bytes, "gzip");
  } catch {
    return decompressWith(bytes, "deflate");
  }
};

const latin1 = (bytes) => Array.from(bytes, (byte) => String.fromCharCode(byte)).join("");
const utf8 = (bytes) => new TextDecoder("utf-8", { fatal: false }).decode(bytes);

// The text fields at the start of the decompressed data (stops before the
// binary photo, which may contain byte 255 too).
export const splitFields = (bytes, count) => {
  const fields = [];
  let start = 0;
  for (let i = 0; i < bytes.length && fields.length < count; i += 1) {
    if (bytes[i] === DELIMITER) {
      fields.push(bytes.subarray(start, i));
      start = i + 1;
    }
  }
  return fields;
};

const genderOf = (value) => GENDERS[String(value || "").trim().toUpperCase()] || "";

// Decompressed Secure QR bytes -> fields.
export const parseSecureQrBytes = (bytes) => {
  const raw = splitFields(bytes, TEXT_FIELDS.length + 1);
  let version = "V1";
  let offset = 0;
  if (raw.length && /^V\d+$/.test(latin1(raw[0]))) {
    version = latin1(raw[0]);
    offset = 1;
  }
  const values = {};
  TEXT_FIELDS.forEach((name, index) => {
    const field = raw[index + offset];
    values[name] = field ? utf8(field).trim() : "";
  });

  const referenceId = values.referenceId;
  const aadhaarLast4 = /^\d{4}/.test(referenceId) ? referenceId.slice(0, 4) : "";
  if (!aadhaarLast4 || !values.name) return null;

  return {
    source: "secure-qr",
    version,
    aadhaarLast4,
    name: values.name,
    dob: isoFromDob(values.dob),
    yearOfBirth: (isoFromDob(values.dob) || "").slice(0, 4),
    gender: genderOf(values.gender),
    careOf: values.careOf,
    address: {
      line1: [values.house, values.street, values.landmark].filter(Boolean).join(", "),
      locality: values.location || values.vtc,
      city: values.vtc || values.subDistrict,
      district: values.district,
      state: values.state,
      pin: /^\d{6}$/.test(values.pincode) ? values.pincode : "",
      postOffice: values.postOffice,
    },
  };
};

const xmlAttr = (xml, name) => {
  const match = xml.match(new RegExp(`\\b${name}\\s*=\\s*"([^"]*)"`, "i")) || xml.match(new RegExp(`\\b${name}\\s*=\\s*'([^']*)'`, "i"));
  return match ? match[1].trim() : "";
};

// Old printed QR (XML). Keeps only the last 4 digits of the number.
export const parseLegacyXmlQr = (xml) => {
  const uid = xmlAttr(xml, "uid").replace(/\s/g, "");
  const name = xmlAttr(xml, "name");
  if (!uid && !name) return null;
  const checksumValid = /^\d{12}$/.test(uid) ? isValidAadhaar(uid) : null;
  const dob = isoFromDob(xmlAttr(xml, "dob"));
  return {
    source: "legacy-qr",
    version: "XML",
    aadhaarLast4: /^\d{12}$/.test(uid) ? uid.slice(-4) : "",
    checksumValid,
    name,
    dob,
    yearOfBirth: dob.slice(0, 4) || xmlAttr(xml, "yob"),
    gender: genderOf(xmlAttr(xml, "gender")),
    careOf: xmlAttr(xml, "co"),
    address: {
      line1: [xmlAttr(xml, "house"), xmlAttr(xml, "street"), xmlAttr(xml, "lm")].filter(Boolean).join(", "),
      locality: xmlAttr(xml, "loc") || xmlAttr(xml, "vtc"),
      city: xmlAttr(xml, "vtc") || xmlAttr(xml, "subdist"),
      district: xmlAttr(xml, "dist"),
      state: xmlAttr(xml, "state"),
      pin: /^\d{6}$/.test(xmlAttr(xml, "pc")) ? xmlAttr(xml, "pc") : "",
      postOffice: xmlAttr(xml, "po"),
    },
  };
};

// The text a QR scanner returned -> Aadhaar fields, or null when it isn't
// an Aadhaar QR.
export const decodeAadhaarQrText = async (text) => {
  const value = String(text || "").trim();
  if (/^\d{100,}$/.test(value)) {
    try {
      return parseSecureQrBytes(await decompress(decimalToBytes(value)));
    } catch {
      return null;
    }
  }
  if (/<\??\s*(xml|PrintLetterBarcodeData)/i.test(value)) return parseLegacyXmlQr(value);
  return null;
};
