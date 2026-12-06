
import { cleanText, isStr } from "./employeeUtils.js";
import { aadhaarLast4From } from "./aadhaar.js";

export const validateProfile = (personal, bank, education) => {
  if (
    !cleanText(personal.firstName) ||
    !cleanText(personal.lastName)
  ) {
    return "First name and last name are required.";
  }

  if (
    personal.panNumber &&
    !/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(personal.panNumber)
  ) {
    return "Invalid PAN number.";
  }

  // Last 4 digits, masked, or a full number checked and then reduced to
  // its last 4 (utils/aadhaar.js).
  const aadhaar = aadhaarLast4From(personal.aadhaarLast4);
  if (aadhaar.error) return aadhaar.error;

  if (
    bank.ifscCode &&
    !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(bank.ifscCode)
  ) {
    return "Invalid IFSC code.";
  }

  if (!Array.isArray(education)) {
    return "Education must be an array.";
  }

  if (education.length > 20) {
    return "You can add a maximum of 20 qualifications.";
  }

  for (const item of education) {
    if (!item || !cleanText(item.qualification)) {
      return "Every education entry needs a qualification.";
    }
  }

  return null;
};

export const validatePhone = phone =>
  !phone ||
  (isStr(phone) && /^[0-9+\-\s]{7,15}$/.test(phone));

export const validateJoiningDate = value =>
  Boolean(value && !Number.isNaN(new Date(value).getTime()));
