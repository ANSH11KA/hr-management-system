// Indian banks and their bank codes, bundled from Razorpay's open IFSC
// dataset (data/indianBanks.json: source, version and licence inside).
// Nothing is fetched at runtime. Pure, tested.
import data from "../data/indianBanks.json" with { type: "json" };

export const BANKS = Object.freeze(data.banks.map((bank) => Object.freeze({ name: bank.name, codes: Object.freeze([...bank.codes]) })));
export const BANK_LIST_VERSION = data.version;

const byName = new Map(BANKS.map((bank) => [bank.name.toLowerCase(), bank]));
const byCode = new Map(BANKS.flatMap((bank) => bank.codes.map((code) => [code, bank])));

const text = (value) => (typeof value === "string" ? value.trim() : "");

export const findBank = (name) => byName.get(text(name).toLowerCase()) || null;
export const bankForCode = (code) => byCode.get(text(code).toUpperCase()) || null;

// A sub-member bank (all its codes end in X) usually has IFSCs under its
// sponsor bank's code, so the prefix alone can't confirm it.
export const isSubMemberBank = (bank) => Boolean(bank) && bank.codes.every((code) => code.endsWith("X"));

// Does this IFSC belong to the chosen bank?
//   "match"     its first 4 letters are one of the bank's codes
//   "mismatch"  they belong to another bank (or no bank), and the chosen
//               bank isn't a sub-member
//   "unknown"   the chosen bank is a sub-member: confirm with the IFSC
//               lookup's bank code (lookupBankCode), when given
export const ifscBankMatch = (ifsc, bankName, lookupBankCode = "") => {
  const bank = findBank(bankName);
  const prefix = text(ifsc).toUpperCase().slice(0, 4);
  if (!bank || prefix.length !== 4) return "mismatch";
  if (bank.codes.includes(prefix)) return "match";
  if (isSubMemberBank(bank)) {
    if (lookupBankCode) return bank.codes.includes(text(lookupBankCode).toUpperCase()) ? "match" : "mismatch";
    return "unknown";
  }
  return "mismatch";
};

// The message for a mismatch: which bank the IFSC belongs to.
export const ifscBankMessage = (ifsc, bankName) => {
  const other = bankForCode(text(ifsc).toUpperCase().slice(0, 4));
  return other
    ? `This IFSC belongs to ${other.name}, not ${bankName}.`
    : `This IFSC's first 4 letters don't match ${bankName}.`;
};
