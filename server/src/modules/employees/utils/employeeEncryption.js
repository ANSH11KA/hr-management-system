import crypto from "crypto";

import { aadhaarLast4From } from "./aadhaar.js";
import { logger } from "../../../shared/utils/logger.js";

const getEncryptionKey = () => {
  const key = process.env.EMPLOYEE_DATA_KEY;

  if (!key) {
    throw new Error(
      "EMPLOYEE_DATA_KEY is not configured."
    );
  }

  const buffer = Buffer.from(key, "base64");

  if (buffer.length !== 32) {
    throw new Error(
      "EMPLOYEE_DATA_KEY must be a base64 encoded 32-byte key."
    );
  }

  return buffer;
};

export const encrypt = value => {
  if (!value) return "";

  const iv = crypto.randomBytes(12);

  const cipher = crypto.createCipheriv(
    "aes-256-gcm",
    getEncryptionKey(),
    iv
  );

  const encrypted = Buffer.concat([
    cipher.update(String(value), "utf8"),
    cipher.final(),
  ]);

  const tag = cipher.getAuthTag();

  return [
    iv.toString("hex"),
    tag.toString("hex"),
    encrypted.toString("hex"),
  ].join(":");
};

export const decrypt = value => {
  if (!value) return "";

  try {
    const parts = String(value).split(":");

    if (parts.length !== 3) return "";

    const [ivHex, tagHex, encryptedHex] = parts;

    if (!ivHex || !tagHex || !encryptedHex) {
      return "";
    }

    const decipher = crypto.createDecipheriv(
      "aes-256-gcm",
      getEncryptionKey(),
      Buffer.from(ivHex, "hex")
    );

    decipher.setAuthTag(
      Buffer.from(tagHex, "hex")
    );

    return Buffer.concat([
      decipher.update(
        Buffer.from(encryptedHex, "hex")
      ),
      decipher.final(),
    ]).toString("utf8");
  } catch {
    logger.error("Could not decrypt an employee field.");

    return "";
  }
};

// Aadhaar: only the last 4 digits are stored (utils/aadhaar.js);
// personal.aadhaarLast4 may still hold the raw input here, and is
// validated before this runs. The old full-number field is always blank.
export const prepareSensitiveFields = (personal, bank) => ({
  personal: {
    ...personal,
    aadhaarLast4: aadhaarLast4From(personal.aadhaarLast4).last4,
    panNumber: encrypt(personal.panNumber),
    aadhaarNumber: "",
    voterIdNumber: encrypt(personal.voterIdNumber),
    passportNumber: encrypt(personal.passportNumber),
    drivingLicenceNumber: encrypt(personal.drivingLicenceNumber),
  },

  bank: {
    ...bank,
    accountNumber: encrypt(bank.accountNumber),
  },
});


// Last 4 Aadhaar digits of a stored employee: aadhaarLast4, or (records
// from before it existed) the last 4 of the old encrypted full number.
export const storedAadhaarLast4 = (personal = {}) => {
  if (personal.aadhaarLast4) return personal.aadhaarLast4;
  const legacy = String(decrypt(personal.aadhaarNumber) || "").replace(/\D/g, "");
  return legacy.length === 12 ? legacy.slice(-4) : "";
};

// Never returns a full Aadhaar number: aadhaarNumber is removed and only
// aadhaarLast4 is sent.
const withoutFullAadhaar = (personal = {}) => {
  const result = { ...personal, aadhaarLast4: storedAadhaarLast4(personal) };
  delete result.aadhaarNumber;
  return result;
};

export const decryptPrivateFields = employee => {
  const result = employee.toObject();

  result.personal = {
    ...withoutFullAadhaar(result.personal),
    panNumber: decrypt(result.personal?.panNumber),
    voterIdNumber: decrypt(
      result.personal?.voterIdNumber
    ),
    drivingLicenceNumber: decrypt(
      result.personal?.drivingLicenceNumber
    ),
    passportNumber: decrypt(
      result.personal?.passportNumber
    ),
  };

  result.bank = {
    ...result.bank,
    accountNumber: decrypt(
      result.bank?.accountNumber
    ),
  };

  return result;
};

export const decryptEmployeeSubdocuments = employee => {
  const result = employee.toObject();

  result.personal = {
    ...withoutFullAadhaar(result.personal),
    panNumber: "",
    voterIdNumber: "",
    passportNumber: "",
    drivingLicenceNumber: "",
  };

  result.bank = {
    ...result.bank,
    accountNumber: "",
  };

  delete result.salary;
  delete result.annualCtc;

  return result;
};
