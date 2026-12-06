import crypto from "crypto";

// Encryption for DSC secrets (token password, e-KYC PIN, download key).
// AES-256-GCM, "<iv hex>:<tag hex>:<ciphertext hex>", with its own key:
// DSC_SECRET_KEY (base64, 32 bytes). No fallback to the other data keys,
// so a leaked company or employee key doesn't open these. Read at call
// time so tests can set it.

const KEY_ERROR = "DSC secrets can't be stored or shown: DSC_SECRET_KEY isn't set on the server.";

const getKey = () => {
  const raw = process.env.DSC_SECRET_KEY;
  if (!raw) throw Object.assign(new Error(KEY_ERROR), { statusCode: 503 });
  const key = Buffer.from(raw, "base64");
  if (key.length !== 32) throw Object.assign(new Error("DSC_SECRET_KEY must be a base64 encoded 32-byte key."), { statusCode: 503 });
  return key;
};

export const dscSecretsConfigured = () => {
  try {
    getKey();
    return true;
  } catch {
    return false;
  }
};

export const encryptDscSecret = (value) => {
  if (!value) return "";
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", getKey(), iv);
  const encrypted = Buffer.concat([cipher.update(String(value), "utf8"), cipher.final()]);
  return [iv.toString("hex"), cipher.getAuthTag().toString("hex"), encrypted.toString("hex")].join(":");
};

// Throws when the value can't be decrypted (wrong key, tampered): a reveal
// must fail loudly rather than show an empty secret.
export const decryptDscSecret = (value) => {
  if (!value) return "";
  const [ivHex, tagHex, dataHex] = String(value).split(":");
  if (!ivHex || !tagHex || !dataHex) throw Object.assign(new Error("This secret is stored in an unknown format."), { statusCode: 500 });
  const decipher = crypto.createDecipheriv("aes-256-gcm", getKey(), Buffer.from(ivHex, "hex"));
  decipher.setAuthTag(Buffer.from(tagHex, "hex"));
  return Buffer.concat([decipher.update(Buffer.from(dataHex, "hex")), decipher.final()]).toString("utf8");
};
