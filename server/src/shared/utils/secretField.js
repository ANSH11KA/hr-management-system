import crypto from "crypto";
import { logger } from "./logger.js";

// Encryption at rest for sensitive company fields (bank account numbers,
// signatory PANs). AES-256-GCM, same format as employeeEncryption.js:
//   "<iv hex>:<tag hex>:<ciphertext hex>"
//
// Key: COMPANY_DATA_KEY if set, otherwise EMPLOYEE_DATA_KEY (base64, 32 bytes).
// Read at call time so tests can set it.

const getKey = () => {
  const raw = process.env.COMPANY_DATA_KEY || process.env.EMPLOYEE_DATA_KEY;
  if (!raw) throw new Error("COMPANY_DATA_KEY (or EMPLOYEE_DATA_KEY) is not configured.");

  const key = Buffer.from(raw, "base64");
  if (key.length !== 32) throw new Error("The company data key must be a base64 encoded 32-byte key.");
  return key;
};

export const encryptSecret = (value) => {
  if (!value) return "";
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", getKey(), iv);
  const encrypted = Buffer.concat([cipher.update(String(value), "utf8"), cipher.final()]);
  return [iv.toString("hex"), cipher.getAuthTag().toString("hex"), encrypted.toString("hex")].join(":");
};

export const decryptSecret = (value) => {
  if (!value) return "";
  const [ivHex, tagHex, dataHex] = String(value).split(":");
  if (!ivHex || !tagHex || !dataHex) return "";

  try {
    const decipher = crypto.createDecipheriv("aes-256-gcm", getKey(), Buffer.from(ivHex, "hex"));
    decipher.setAuthTag(Buffer.from(tagHex, "hex"));
    return Buffer.concat([decipher.update(Buffer.from(dataHex, "hex")), decipher.final()]).toString("utf8");
  } catch {
    logger.error("Could not decrypt a company field.");
    return "";
  }
};

// Keyed hash for duplicate checks without decrypting (HMAC-SHA256).
export const hashSecret = (value) =>
  value ? crypto.createHmac("sha256", getKey()).update(`company-secret:${value}`).digest("hex") : "";

// "•••• 4521". Shows at most `visible` trailing characters.
export const maskTail = (value, visible = 4) => {
  const text = String(value ?? "");
  if (!text) return "";
  return `•••• ${text.slice(-Math.min(visible, text.length))}`;
};
