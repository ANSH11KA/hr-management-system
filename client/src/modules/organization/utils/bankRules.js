// Company bank accounts and addresses: client-side rules (the server has
// the same: utils/indianBanks.js, utils/bankPurposes.js). Pure, tested.

// --------------------------------------------------
// Banks (list from GET /organization/banks: [{ name, codes }])
// --------------------------------------------------

const text = (value) => String(value ?? "").trim();

export const findBank = (banks, name) => {
  const wanted = text(name).toLowerCase();
  return wanted ? (banks || []).find((bank) => bank.name.toLowerCase() === wanted) || null : null;
};

const isSubMember = (bank) => bank.codes.every((code) => code.endsWith("X"));

// "" when the IFSC's first 4 letters fit the chosen bank, else a message.
// A sub-member bank (codes ending in X) uses its sponsor's IFSCs: the
// server confirms those with the IFSC lookup, so nothing is shown here.
export const ifscBankError = (banks, bankName, ifsc) => {
  const bank = findBank(banks, bankName);
  const prefix = text(ifsc).toUpperCase().slice(0, 4);
  if (!bank || prefix.length < 4 || isSubMember(bank) || bank.codes.includes(prefix)) return "";
  const other = (banks || []).find((item) => item.codes.includes(prefix));
  return other ? `This IFSC belongs to ${other.name}, not ${bank.name}.` : `This IFSC's first 4 letters don't match ${bank.name}.`;
};

// The bank an IFSC belongs to (to pre-fill the bank when it's empty).
export const bankForIfsc = (banks, ifsc) => {
  const prefix = text(ifsc).toUpperCase().slice(0, 4);
  return prefix.length === 4 ? (banks || []).find((bank) => bank.codes.includes(prefix)) || null : null;
};

// --------------------------------------------------
// Purposes (09 Settings)
// --------------------------------------------------

export const DEFAULT_BANK_PURPOSES = Object.freeze([
  { key: "salary", label: "Salary disbursement", active: true },
  { key: "operations", label: "Business operations", active: true },
  { key: "tax", label: "Tax payments", active: true },
  { key: "vendor", label: "Vendor payments", active: true },
  { key: "other", label: "Other", active: true },
]);

export const purposesOf = (company) =>
  (Array.isArray(company?.bankAccountPurposes) && company.bankAccountPurposes.length ? company.bankAccountPurposes : DEFAULT_BANK_PURPOSES).map(
    ({ key, label, active }) => ({ key, label, active: active !== false })
  );

// Chips for the bank form: active purposes, plus disabled ones the account
// already has (marked).
export const purposeOptions = (company, selected = []) =>
  purposesOf(company)
    .filter((item) => item.active || selected.includes(item.key))
    .map((item) => ({ value: item.key, label: item.active ? item.label : `${item.label} (disabled)` }));

export const purposeLabel = (company, key) => purposesOf(company).find((item) => item.key === key)?.label || key;

// --------------------------------------------------
// GSTIN (registrations of type "gstin": [{ _id, number, state }])
// --------------------------------------------------

const sameState = (a, b) => text(a).toLowerCase().replace(/\s+/g, " ") === text(b).toLowerCase().replace(/\s+/g, " ") && text(a) !== "";

// Address: the GSTIN of the same state, if exactly one; else "".
export const gstinForState = (gstins, state) => {
  const matches = (gstins || []).filter((item) => sameState(item.state, state));
  return matches.length === 1 ? String(matches[0]._id) : "";
};

// Bank account: the company's only GSTIN, else "".
export const onlyGstin = (gstins) => ((gstins || []).length === 1 ? String(gstins[0]._id) : "");

export const gstinOptions = (gstins) =>
  (gstins || []).map((item) => ({ value: String(item._id), label: `${item.number}${item.state ? ` · ${item.state}` : ""}` }));
