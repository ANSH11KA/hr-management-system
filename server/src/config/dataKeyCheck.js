// Counts which key opens each stored encrypted value, for
// src/scripts/checkDataKeys.js (read only; prints counts only). Pure apart
// from the database reads, so it can be tested without a database.
import crypto from "node:crypto";

// Encrypted value format of all three: "<iv hex>:<tag hex>:<ciphertext hex>".
const FORMAT = /^[0-9a-f]{24}:[0-9a-f]{32}:[0-9a-f]+$/i;

// -> { state: "missing" | "invalid" | "ok", key?: Buffer }
export const readKey = (raw) => {
  if (!raw || !String(raw).trim()) return { state: "missing" };
  const key = Buffer.from(String(raw).trim(), "base64");
  return key.length === 32 ? { state: "ok", key } : { state: "invalid" };
};

// The plain text, or null when this key doesn't open it.
export const openWith = (value, key) => {
  if (!key) return null;
  try {
    const [iv, tag, data] = String(value).split(":");
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "hex"));
    decipher.setAuthTag(Buffer.from(tag, "hex"));
    return Buffer.concat([decipher.update(Buffer.from(data, "hex")), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
};

// -> { kind: "empty" | "plain" | "own" | "fallback" | "neither", text? }
export const classify = (value, ownKey, fallbackKey) => {
  if (value === undefined || value === null || value === "") return { kind: "empty" };
  if (typeof value !== "string" || !FORMAT.test(value)) return { kind: "plain" };
  const own = openWith(value, ownKey);
  if (own !== null) return { kind: "own", text: own, key: ownKey };
  const fallback = openWith(value, fallbackKey);
  if (fallback !== null) return { kind: "fallback", text: fallback, key: fallbackKey };
  return { kind: "neither" };
};

// The company bank number's duplicate-check hash (secretField.js hashSecret).
export const companyHash = (number, key) => crypto.createHmac("sha256", key).update(`company-secret:${number}`).digest("hex");

const get = (doc, dotted) => dotted.split(".").reduce((value, part) => (value == null ? undefined : value[part]), doc);

// Every encrypted field. group: which key opens it.
export const FIELDS = [
  ["employees", "personal.panNumber", "employee"],
  ["employees", "personal.aadhaarNumber", "employee"],
  ["employees", "personal.voterIdNumber", "employee"],
  ["employees", "personal.passportNumber", "employee"],
  ["employees", "personal.drivingLicenceNumber", "employee"],
  ["employees", "bank.accountNumber", "employee"],
  ["employeedrafts", "data", "employee"],
  ["companybankaccounts", "accountNumberEncrypted", "company"],
  ["companybankaccounts", "pendingChange.accountNumberEncrypted", "company"],
  ["companysignatories", "panEncrypted", "company"],
  ["companydscs", "tokenPasswordEncrypted", "dsc"],
  ["companydscs", "ekycPinEncrypted", "dsc"],
  ["companydscs", "downloadKeyEncrypted", "dsc"],
];

// { employee: { own, fallback }, ... } from the environment's keys.
export const keysFor = (env) => {
  const employee = readKey(env.EMPLOYEE_DATA_KEY);
  const company = readKey(env.COMPANY_DATA_KEY);
  const dsc = readKey(env.DSC_SECRET_KEY);
  return {
    status: { employee, company, dsc },
    employee: { own: employee.key, fallback: null },
    company: { own: company.key, fallback: employee.key },
    dsc: { own: dsc.key, fallback: null },
  };
};

const keyLine = (name, k) => `${name} ${k.state === "ok" ? "set (valid)" : k.state === "invalid" ? "set but NOT a base64 32-byte key" : "not set"}`;

export const check = async (db, env = process.env, print = console.log) => {
  const keys = keysFor(env);
  const { employee, company, dsc } = keys.status;
  const same = employee.key && company.key ? (employee.key.equals(company.key) ? "yes" : "no") : "n/a";
  print("Read only. Counts only: no values, names, ids or keys are printed. Nothing is changed.");
  print(`Keys in this environment: ${keyLine("EMPLOYEE_DATA_KEY", employee)}; ${keyLine("COMPANY_DATA_KEY", company)} (same as EMPLOYEE_DATA_KEY: ${same}); ${keyLine("DSC_SECRET_KEY", dsc)}`);
  print("Code's fallback: company fields use EMPLOYEE_DATA_KEY when COMPANY_DATA_KEY is unset; employee and DSC fields have none.");
  print("");
  const header = ["field", "own key", "total", "empty", "plain", "own key", "fallback", "neither"];
  const rows = [];
  const hash = { checked: 0, match: 0, differ: 0, missing: 0 };
  for (const [collection, field, group] of FIELDS) {
    const { own, fallback } = keys[group];
    const counts = { total: 0, empty: 0, plain: 0, own: 0, fallback: 0, neither: 0 };
    const hashField = field.replace(/accountNumberEncrypted$/, "accountNumberHash");
    const projection = { [field]: 1, ...(collection === "companybankaccounts" ? { [hashField]: 1 } : {}) };
    for await (const doc of db.collection(collection).find({}, { projection })) {
      const value = get(doc, field);
      if (value === undefined && field.startsWith("pendingChange.") && !doc.pendingChange) continue; // no pending change
      counts.total += 1;
      const result = classify(value, own, fallback);
      counts[result.kind] += 1;
      if (collection === "companybankaccounts" && result.text) {
        const stored = get(doc, hashField);
        hash.checked += 1;
        if (!stored) hash.missing += 1;
        else if (stored === companyHash(result.text, result.key)) hash.match += 1;
        else hash.differ += 1;
      }
    }
    const ownName = { employee: "EMPLOYEE_DATA_KEY", company: "COMPANY_DATA_KEY", dsc: "DSC_SECRET_KEY" }[group];
    rows.push([`${collection} ${field}`, ownName, counts.total, counts.empty, counts.plain, own ? counts.own : "no key", group === "company" ? (fallback ? counts.fallback : "no key") : "-", counts.neither]);
  }
  const widths = header.map((h, i) => Math.max(String(h).length, ...rows.map((r) => String(r[i]).length)));
  const line = (r) => r.map((cell, i) => (i < 2 ? String(cell).padEnd(widths[i]) : String(cell).padStart(widths[i]))).join("  ");
  print(line(header));
  rows.forEach((r) => print(line(r)));
  print("");
  print("plain = not in the encrypted format (read back as empty by the app); neither = encrypted, but no key here opens it (also read back as empty).");
  print(`Company bank numbers' duplicate-check hash, for numbers that opened: ${hash.match} match the key that opened them, ${hash.differ} differ, ${hash.missing} have none (of ${hash.checked}).`);
  const now = new Date();
  const codes = await db.collection("users").countDocuments({ resetCodeHash: { $nin: [null, ""] }, resetExpiresAt: { $gt: now } });
  const invites = await db.collection("users").countDocuments({ inviteTokenHash: { $nin: [null, ""] }, inviteExpiresAt: { $gt: now } });
  print(`Depends on JWT_SECRET: unused Forgot password codes still valid: ${codes} (they stop working if JWT_SECRET changes; a new code can be asked for). Open invite links: ${invites} (not tied to JWT_SECRET).`);
};
