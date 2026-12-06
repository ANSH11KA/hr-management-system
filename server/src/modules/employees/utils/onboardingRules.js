// Validation for the Create employee fields added with the 9-section form:
// identity (Aadhaar last 4, individual PAN), bank MICR, statutory numbers,
// attendance mode and biometric consent. Pure; each returns
// { values, errors } where errors maps field paths to messages.

import { aadhaarLast4From, moveAadhaarInput } from "./aadhaar.js";

const text = (value) => (typeof value === "string" ? value.trim() : "");
const bool = (value) => value === true || value === "true";

export const ATTENDANCE_MODES = Object.freeze(["web", "biometric", "web_and_biometric"]);
export const CONSENT_METHODS = Object.freeze(["signed_form", "digital"]);
export const usesBiometric = (mode) => mode === "biometric" || mode === "web_and_biometric";

// Identity: only the last 4 digits of Aadhaar are kept. A full number is
// accepted only to check it (Verhoeff), then reduced to its last 4
// (utils/aadhaar.js). PAN must be an individual's.
export const validateIdentity = (input = {}) => {
  const personal = moveAadhaarInput(input);
  const errors = {};
  const aadhaar = aadhaarLast4From(personal.aadhaarLast4);
  if (aadhaar.error) errors["personal.aadhaarLast4"] = aadhaar.error;
  const aadhaarLast4 = aadhaar.last4;

  const pan = text(personal.panNumber).toUpperCase();
  if (pan && !/^[A-Z]{5}\d{4}[A-Z]$/.test(pan)) errors["personal.panNumber"] = "Invalid PAN.";
  else if (pan && pan[3] !== "P") errors["personal.panNumber"] = "This PAN isn't an individual's (the 4th letter must be P).";

  const fatherName = text(personal.fatherName);
  if (fatherName.length > 120) errors["personal.fatherName"] = "Must not exceed 120 characters.";

  return { values: { aadhaarLast4, aadhaarNumber: "", panNumber: pan, fatherName }, errors };
};

export const validateMicr = (bank = {}) => {
  const micr = text(bank.micr);
  return micr && !/^\d{9}$/.test(micr) ? { values: { micr }, errors: { "bank.micr": "MICR must be 9 digits." } } : { values: { micr }, errors: {} };
};

// UAN: 12 digits. PF number: region/office/establishment/member, e.g.
// MH/BAN/0012345/000/0001234 (letters, digits and slashes). ESIC IP
// number: 10 or 17 digits.
export const validateStatutory = (input = {}) => {
  const errors = {};
  const pfApplicable = bool(input.pfApplicable);
  const esicApplicable = bool(input.esicApplicable);
  const uan = text(input.uan).replace(/\s/g, "");
  const pfNumber = text(input.pfNumber).toUpperCase().replace(/\s/g, "");
  const esicNumber = text(input.esicNumber).replace(/\s/g, "");

  if (uan && !/^\d{12}$/.test(uan)) errors["statutory.uan"] = "UAN must be 12 digits.";
  if (pfNumber && !/^[A-Z]{2}\/?[A-Z]{3}\/?\d{1,7}(\/?\d{0,3})?\/?\d{1,7}$/.test(pfNumber)) errors["statutory.pfNumber"] = "Enter the PF number as on the PF slip, e.g. MH/BAN/0012345/000/0001234.";
  if (esicNumber && !/^(\d{10}|\d{17})$/.test(esicNumber)) errors["statutory.esicNumber"] = "ESIC number must be 10 or 17 digits.";

  return { values: { pfApplicable, uan, pfNumber, esicApplicable, esicNumber }, errors };
};

// Attendance mode and biometric consent. Biometric capture needs recorded
// consent (date and how it was given) before the employee is enrolled.
export const validateAttendanceSetup = (input = {}, { today, userId = null } = {}) => {
  const errors = {};
  const mode = input.mode === undefined || input.mode === "" ? "web" : input.mode;
  if (!ATTENDANCE_MODES.includes(mode)) errors["attendance.mode"] = "Select how attendance is recorded.";

  const deviceUserId = text(input.deviceUserId);
  if (deviceUserId && !/^[A-Za-z0-9-]{1,32}$/.test(deviceUserId)) errors["attendance.deviceUserId"] = "Use letters, digits or dashes (up to 32).";

  const consent = input.biometricConsent || {};
  const given = bool(consent.given);
  const date = text(consent.date) || null;
  const method = text(consent.method) || null;

  if (usesBiometric(mode)) {
    if (!given) errors["attendance.biometricConsent.given"] = "Biometric attendance needs the employee's consent.";
    if (!date) errors["attendance.biometricConsent.date"] = "Enter the date consent was given.";
    if (!method) errors["attendance.biometricConsent.method"] = "Select how consent was given.";
  }
  if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) errors["attendance.biometricConsent.date"] = "Enter a valid date.";
  else if (date && today && date > today) errors["attendance.biometricConsent.date"] = "Consent can't be dated in the future.";
  if (method && !CONSENT_METHODS.includes(method)) errors["attendance.biometricConsent.method"] = "Select how consent was given.";

  const recorded = given && usesBiometric(mode);
  return {
    values: {
      mode,
      deviceUserId: usesBiometric(mode) ? deviceUserId : "",
      biometricConsent: recorded
        ? { given: true, date, method, recordedBy: userId, withdrawnAt: null }
        : { given: false, date: null, method: null, recordedBy: null, withdrawnAt: null },
    },
    errors,
  };
};

// The first message of an errors map, for the older single-message
// responses.
export const firstError = (errors) => Object.values(errors)[0] || "";
