// Bank account purposes: a list each company keeps in 09 Settings (add,
// rename, disable; never delete, since accounts keep the key). A company
// that never saved its list uses these five. Pure, tested.

import { checkAs } from "../../../shared/validation/fieldRules.js";

export const DEFAULT_BANK_PURPOSES = Object.freeze([
  { key: "salary", label: "Salary disbursement", active: true },
  { key: "operations", label: "Business operations", active: true },
  { key: "tax", label: "Tax payments", active: true },
  { key: "vendor", label: "Vendor payments", active: true },
  { key: "other", label: "Other", active: true },
]);

export const MAX_BANK_PURPOSES = 30;
const KEY = /^[a-z0-9_]{1,40}$/;

// The company's list (or the defaults), as plain objects.
export const purposesOf = (company) =>
  (Array.isArray(company?.bankAccountPurposes) && company.bankAccountPurposes.length ? company.bankAccountPurposes : DEFAULT_BANK_PURPOSES).map(
    ({ key, label, active }) => ({ key, label, active: active !== false })
  );

const slug = (label) =>
  label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 40) || "purpose";

// Settings input -> { errors, values }. input: [{ key?, label, active }].
// Existing keys keep their place even if missing from the input (they
// can be disabled, not removed); a new row gets a key from its label.
export const normaliseBankPurposes = (input, current = DEFAULT_BANK_PURPOSES) => {
  const errors = {};
  if (!Array.isArray(input)) return { errors: { bankAccountPurposes: "Send the list of purposes." }, values: null };
  if (input.length > MAX_BANK_PURPOSES) errors.bankAccountPurposes = `At most ${MAX_BANK_PURPOSES} purposes.`;

  const known = new Map(current.map((item) => [item.key, item]));
  const used = new Set();
  const labels = new Set();
  const values = [];

  input.slice(0, MAX_BANK_PURPOSES).forEach((raw = {}, index) => {
    const path = `bankAccountPurposes.${index}.label`;
    const label = typeof raw.label === "string" ? raw.label.replace(/\s+/g, " ").trim() : "";
    if (!label) errors[path] = "Enter a name.";
    else if (label.length > 40) errors[path] = "Must not exceed 40 characters.";
    else if (labels.has(label.toLowerCase())) errors[path] = "This purpose is already in the list.";
    else if (checkAs("orgName", label, "Purpose")) errors[path] = checkAs("orgName", label, "Purpose");
    labels.add(label.toLowerCase());

    let key = typeof raw.key === "string" ? raw.key : "";
    if (key && (!KEY.test(key) || !known.has(key))) {
      errors[path] = "Unknown purpose. Reload the page.";
      return;
    }
    if (!key) {
      const base = slug(label);
      key = base;
      for (let n = 2; known.has(key) || used.has(key); n += 1) key = `${base}_${n}`.slice(0, 40);
    }
    if (used.has(key)) return; // the same row sent twice
    used.add(key);
    values.push({ key, label, active: raw.active !== false });
  });

  // Rows that existed but weren't sent stay, disabled.
  for (const item of current) {
    if (!used.has(item.key)) values.push({ key: item.key, label: item.label, active: false });
  }

  if (!values.some((item) => item.active)) errors.bankAccountPurposes = "Keep at least one purpose active.";
  return { errors, values };
};

// Purposes a bank account may use: active ones, plus any it already has
// (a disabled purpose stays on accounts that use it).
export const allowedPurposeKeys = (company, existing = []) => {
  const list = purposesOf(company);
  return new Set([...list.filter((item) => item.active).map((item) => item.key), ...existing.filter((key) => list.some((item) => item.key === key))]);
};
