import crypto from "crypto";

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
    console.error(
      "Could not decrypt an employee field."
    );

    return "";
  }
};

export const prepareSensitiveFields = (personal, bank) => ({
  personal: {
    ...personal,
    panNumber: encrypt(personal.panNumber),
    aadhaarNumber: encrypt(personal.aadhaarNumber),
    voterIdNumber: encrypt(personal.voterIdNumber),
    passportNumber: encrypt(personal.passportNumber),
  },

  bank: {
    ...bank,
    accountNumber: encrypt(bank.accountNumber),
  },
});


export const decryptPrivateFields = employee => {
  const result = employee.toObject();

  result.personal = {
    ...result.personal,
    panNumber: decrypt(result.personal?.panNumber),
    aadhaarNumber: decrypt(
      result.personal?.aadhaarNumber
    ),
    voterIdNumber: decrypt(
      result.personal?.voterIdNumber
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
    ...result.personal,
    panNumber: "",
    aadhaarNumber: "",
    voterIdNumber: "",
    passportNumber: "",
  };

  result.bank = {
    ...result.bank,
    accountNumber: "",
  };

  delete result.salary;

  return result;
};
