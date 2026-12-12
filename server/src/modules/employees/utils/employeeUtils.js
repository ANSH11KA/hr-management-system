import { moveAadhaarInput } from "./aadhaar.js";

export const isStr = value => typeof value === "string";

export const hasOwn = (object, key) =>
  Object.prototype.hasOwnProperty.call(object, key);

export const cleanText = value =>
  typeof value === "string" ? value.trim() : "";

export const parseObject = value => {
  if (!value) return {};

  if (
    typeof value === "object" &&
    !Array.isArray(value)
  ) {
    return value;
  }

  try {
    const parsed = JSON.parse(value);

    return parsed &&
      typeof parsed === "object" &&
      !Array.isArray(parsed)
      ? parsed
      : {};
  } catch {
    return {};
  }
};

export const parseArray = value => {
  if (Array.isArray(value)) return value;

  if (!value) return [];

  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

// Aadhaar input (aadhaarLast4, or the older aadhaarNumber key) ends up in
// aadhaarLast4, still raw; validateProfile / validateIdentity check it and
// prepareSensitiveFields keeps only the last 4 digits (utils/aadhaar.js).
// hideBirthday is the person's own choice (PUT /celebrations/me); an
// employee create or edit never sets it.
const fromInput = (personal) => {
  const result = moveAadhaarInput(personal);
  delete result.hideBirthday;
  return result;
};

export const normalizePersonal = personal => ({
  ...fromInput(personal),
  firstName: cleanText(personal.firstName),
  middleName: cleanText(personal.middleName),
  lastName: cleanText(personal.lastName),
  panNumber: cleanText(personal.panNumber).toUpperCase(),
  voterIdNumber: cleanText(personal.voterIdNumber)
    .toUpperCase(),
  passportNumber: cleanText(personal.passportNumber)
    .toUpperCase(),
  drivingLicenceNumber: cleanText(personal.drivingLicenceNumber)
    .toUpperCase()
    .replace(/[\s-]/g, ""),
});

export const normalizeBank = bank => ({
  ...bank,
  accountHolderName: cleanText(bank.accountHolderName),
  bankName: cleanText(bank.bankName),
  branchName: cleanText(bank.branchName),
  branchAddress: cleanText(bank.branchAddress),
  ifscCode: cleanText(bank.ifscCode).toUpperCase(),
  accountNumber: cleanText(bank.accountNumber)
    .replace(/\s/g, ""),
});

export const normalizePersonalPatch = personal => {
  const result = fromInput(personal);

  for (const key of ["firstName", "middleName", "lastName"]) {
    if (hasOwn(personal, key)) {
      result[key] = cleanText(personal[key]);
    }
  }

  if (hasOwn(personal, "panNumber")) {
    result.panNumber = cleanText(personal.panNumber).toUpperCase();
  }

  if (hasOwn(personal, "voterIdNumber")) {
    result.voterIdNumber = cleanText(personal.voterIdNumber)
      .toUpperCase();
  }

  if (hasOwn(personal, "passportNumber")) {
    result.passportNumber = cleanText(personal.passportNumber)
      .toUpperCase();
  }

  return result;
};

export const normalizeBankPatch = bank => {
  const result = { ...bank };

  for (const key of [
    "accountHolderName",
    "bankName",
    "branchName",
    "branchAddress",
  ]) {
    if (hasOwn(bank, key)) {
      result[key] = cleanText(bank[key]);
    }
  }

  if (hasOwn(bank, "ifscCode")) {
    result.ifscCode = cleanText(bank.ifscCode).toUpperCase();
  }

  if (hasOwn(bank, "accountNumber")) {
    result.accountNumber = cleanText(bank.accountNumber)
      .replace(/\s/g, "");
  }

  return result;
};

export const makeEmployeeName = personal =>
  [
    cleanText(personal.firstName),
    cleanText(personal.middleName),
    cleanText(personal.lastName),
  ]
    .filter(Boolean)
    .join(" ");
