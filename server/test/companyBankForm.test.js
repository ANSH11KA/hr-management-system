// Company bank accounts: bank from the bundled list, IFSC must match it,
// serial no. (unique per company), GSTIN, branch address from the IFSC
// lookup, 9-18 digit numbers, company-configurable purposes. No
// database: the model lookups the validation makes are stubbed.
import { describe, test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";

process.env.COMPANY_DATA_KEY = crypto.randomBytes(32).toString("base64");

const { BANKS, findBank, bankForCode, ifscBankMatch, ifscBankMessage, isSubMemberBank } = await import("../src/modules/organization/utils/indianBanks.js");
const { DEFAULT_BANK_PURPOSES, normaliseBankPurposes, purposesOf, allowedPurposeKeys } = await import("../src/modules/organization/utils/bankPurposes.js");
const { branchPin, composeBranchAddress, createIfscLookup } = await import("../src/modules/organization/services/ifscLookup.js");
const { validateRequest, publicAccount } = await import("../src/modules/organization/services/companyBankService.js");
const { default: CompanyBankAccount } = await import("../src/modules/organization/models/CompanyBankAccount.js");
const { default: CompanyDocument } = await import("../src/modules/organization/models/CompanyDocument.js");
const { default: CompanyRegistration } = await import("../src/modules/organization/models/CompanyRegistration.js");

const COMPANY = { _id: "6b0ff0faa8204805106d41a1" };
const GST_ID = "6b0ff0faa8204805106d41b2";
const DOC_ID = "6b0ff0faa8204805106d41c3";

describe("bundled bank list", () => {
  test("has the source, version and licence, and nothing to fetch", () => {
    const data = JSON.parse(fs.readFileSync(new URL("../src/modules/organization/data/indianBanks.json", import.meta.url), "utf8"));
    assert.match(data.source, /razorpay\/ifsc/);
    assert.match(data.licence, /MIT/);
    assert.ok(BANKS.length > 1000);
    assert.ok(BANKS.every((bank) => bank.name && bank.codes.every((code) => /^[A-Z]{4}$/.test(code))));
  });

  test("names and codes", () => {
    assert.deepEqual(findBank("hdfc bank").codes, ["HDFC"]);
    assert.equal(bankForCode("sbin").name, "State Bank of India");
    assert.equal(findBank("Not A Bank"), null);
  });

  test("the IFSC's first 4 letters must be the chosen bank's code", () => {
    assert.equal(ifscBankMatch("HDFC0001234", "HDFC Bank"), "match");
    assert.equal(ifscBankMatch("SBIN0001234", "HDFC Bank"), "mismatch");
    assert.equal(ifscBankMessage("SBIN0001234", "HDFC Bank"), "This IFSC belongs to State Bank of India, not HDFC Bank.");
    assert.equal(ifscBankMatch("HDFC0001234", "Not A Bank"), "mismatch");
  });

  test("sub-member banks (codes ending in X) are confirmed with the lookup's bank code", () => {
    const sub = BANKS.find(isSubMemberBank);
    assert.ok(sub, "the list has sub-member banks");
    assert.equal(ifscBankMatch("HDFC0CABC12", sub.name), "unknown");
    assert.equal(ifscBankMatch("HDFC0CABC12", sub.name, sub.codes[0]), "match");
    assert.equal(ifscBankMatch("HDFC0CABC12", sub.name, "HDFC"), "mismatch");
  });
});

describe("branch address from the IFSC lookup", () => {
  test("PIN from the address", () => {
    assert.equal(branchPin("NO 5, 1ST FLOOR, BANGALORE - 560 034"), "560034");
    assert.equal(branchPin("ROOM 101, 2ND CROSS"), "");
  });

  test("address, city, district, state, PIN without repeats", () => {
    assert.equal(
      composeBranchAddress({ address: "SANDOZ HOUSE, WORLI, MUMBAI 400018", city: "MUMBAI", district: "MUMBAI", state: "MAHARASHTRA" }),
      "SANDOZ HOUSE, WORLI, MUMBAI, MAHARASHTRA, 400018"
    );
    assert.equal(composeBranchAddress({ address: "PLOT 12, MG ROAD", city: "PUNE", district: "PUNE", state: "MAHARASHTRA" }), "PLOT 12, MG ROAD, PUNE, MAHARASHTRA");
  });

  test("the lookup returns the bank code and the full branch address", async () => {
    const lookup = createIfscLookup({
      fetchImpl: async () => ({
        ok: true,
        status: 200,
        json: async () => ({ BANK: "HDFC Bank", BANKCODE: "HDFC", BRANCH: "WORLI", ADDRESS: "SANDOZ HOUSE, WORLI, MUMBAI 400018", CITY: "MUMBAI", DISTRICT: "MUMBAI", STATE: "MAHARASHTRA", MICR: "400240015" }),
      }),
    });
    const result = await lookup("HDFC0000001");
    assert.equal(result.bankCode, "HDFC");
    assert.equal(result.pin, "400018");
    assert.equal(result.district, "MUMBAI");
    assert.equal(result.branchAddress, "SANDOZ HOUSE, WORLI, MUMBAI, MAHARASHTRA, 400018");
  });
});

describe("bank account purposes (09 Settings)", () => {
  test("a company that never saved its list gets today's five", () => {
    assert.deepEqual(purposesOf({}).map((p) => p.key), ["salary", "operations", "tax", "vendor", "other"]);
  });

  test("add, rename, disable; keys never change; rows aren't removed", () => {
    const { errors, values } = normaliseBankPurposes(
      [
        { key: "salary", label: "Payroll", active: true },
        { key: "tax", label: "Tax payments", active: false },
        { label: "Petty cash" },
      ],
      DEFAULT_BANK_PURPOSES
    );
    assert.deepEqual(errors, {});
    assert.deepEqual(values[0], { key: "salary", label: "Payroll", active: true });
    assert.deepEqual(values[1], { key: "tax", label: "Tax payments", active: false });
    assert.deepEqual(values[2], { key: "petty_cash", label: "Petty cash", active: true });
    assert.deepEqual(values.slice(3).map((v) => [v.key, v.active]), [["operations", false], ["vendor", false], ["other", false]], "not sent: kept, disabled");
  });

  test("names required, unique, at most 40; one must stay active; unknown keys refused", () => {
    const { errors } = normaliseBankPurposes([{ key: "salary", label: "" }, { label: "Tax payments" }, { label: "tax payments" }], DEFAULT_BANK_PURPOSES);
    assert.equal(errors["bankAccountPurposes.0.label"], "Enter a name.");
    assert.equal(errors["bankAccountPurposes.2.label"], "This purpose is already in the list.");
    assert.equal(normaliseBankPurposes([{ key: "salary", label: "Salary", active: false }], [DEFAULT_BANK_PURPOSES[0]]).errors.bankAccountPurposes, "Keep at least one purpose active.");
    assert.match(normaliseBankPurposes([{ key: "hacked", label: "X" }], DEFAULT_BANK_PURPOSES).errors["bankAccountPurposes.0.label"], /Unknown purpose/);
    assert.match(normaliseBankPurposes([{ label: "x".repeat(41) }], DEFAULT_BANK_PURPOSES).errors["bankAccountPurposes.0.label"], /40/);
  });

  test("a new key doesn't clash with an existing one", () => {
    const { values } = normaliseBankPurposes([{ key: "other", label: "Misc" }, { label: "Other" }], DEFAULT_BANK_PURPOSES);
    assert.equal(values[1].key, "other_2");
  });

  test("accounts may use active purposes, and keep disabled ones they have", () => {
    const company = { bankAccountPurposes: [{ key: "salary", label: "Salary", active: true }, { key: "tax", label: "Tax", active: false }] };
    assert.deepEqual([...allowedPurposeKeys(company)], ["salary"]);
    assert.deepEqual([...allowedPurposeKeys(company, ["tax"])].sort(), ["salary", "tax"]);
  });
});

describe("validateRequest", () => {
  const stubs = {};
  beforeEach(() => {
    stubs.registrations = [GST_ID];
    stubs.serialTaken = false;
    CompanyRegistration.exists = async (query) => (stubs.registrations.includes(String(query._id)) ? { _id: query._id } : null);
    CompanyDocument.exists = async () => ({ _id: DOC_ID });
    CompanyBankAccount.exists = async () => (stubs.serialTaken ? { _id: "x" } : null);
    CompanyBankAccount.findOne = () => ({ lean: async () => null });
  });

  const body = (extra = {}) => ({
    serialNo: "BA-01",
    gstRegistration: GST_ID,
    bankName: "HDFC Bank",
    ifsc: "HDFC0001234",
    branch: "SANDOZ HOUSE, WORLI, MUMBAI, MAHARASHTRA, 400018",
    holderName: "Nest N Best Resorts Pvt Ltd",
    accountNumber: "50100123456789",
    confirmAccountNumber: "50100123456789",
    accountType: "current",
    purposes: ["salary"],
    proofDocument: DOC_ID,
    ...extra,
  });
  const fields = async (input, options) => {
    try {
      await validateRequest(COMPANY, input, options);
      return {};
    } catch (error) {
      return error.fields || { error: error.message };
    }
  };

  test("a complete request passes and keeps the bank's listed name", async () => {
    const details = await validateRequest(COMPANY, body({ bankName: "hdfc bank" }));
    assert.equal(details.bankName, "HDFC Bank");
    assert.equal(details.serialNo, "BA-01");
    assert.equal(String(details.gstRegistration), GST_ID);
    assert.equal(details.accountNumberLast4, "6789");
  });

  test("serial no. and GSTIN are required", async () => {
    const errors = await fields(body({ serialNo: "", gstRegistration: "" }));
    assert.equal(errors.serialNo, "Enter the account serial no.");
    assert.equal(errors.gstRegistration, "Select the GSTIN this account belongs to.");
  });

  test("the GSTIN must be one of the company's", async () => {
    stubs.registrations = [];
    assert.match((await fields(body())).gstRegistration, /isn't one of this company's/);
  });

  test("the serial no. is unique per company", async () => {
    stubs.serialTaken = true;
    assert.equal((await fields(body())).serialNo, "Another account of this company has this serial no.");
  });

  test("the bank comes from the list and the IFSC must match it", async () => {
    assert.equal((await fields(body({ bankName: "My Bank" }))).bankName, "Choose the bank from the list.");
    assert.equal((await fields(body({ ifsc: "SBIN0001234" }))).ifsc, "This IFSC belongs to State Bank of India, not HDFC Bank.");
  });

  test("a sub-member bank is confirmed with the IFSC lookup", async () => {
    const sub = BANKS.find(isSubMemberBank);
    const yes = async () => ({ bankCode: sub.codes[0] });
    const no = async () => ({ bankCode: "HDFC" });
    const down = async () => {
      throw new Error("unavailable");
    };
    assert.deepEqual(await fields(body({ bankName: sub.name, ifsc: "HDFC0CABC12" }), { lookupIfsc: yes }), {});
    assert.match((await fields(body({ bankName: sub.name, ifsc: "HDFC0CABC12" }), { lookupIfsc: no })).ifsc, /belongs to HDFC Bank/);
    // Lookup down at save time: saved anyway, with the amber flag.
    assert.deepEqual(await fields(body({ bankName: sub.name, ifsc: "HDFC0CABC12" }), { lookupIfsc: down }), {});
    const unconfirmed = await validateRequest(COMPANY, body({ bankName: sub.name, ifsc: "HDFC0CABC12" }), { lookupIfsc: down });
    assert.equal(unconfirmed.ifscUnconfirmed, true);
    const confirmed = await validateRequest(COMPANY, body({ bankName: sub.name, ifsc: "HDFC0CABC12" }), { lookupIfsc: yes });
    assert.equal(confirmed.ifscUnconfirmed, false);
    assert.equal((await validateRequest(COMPANY, body())).ifscUnconfirmed, false, "listed code: no lookup needed");
    assert.equal(publicAccount({ ...unconfirmed, _id: "x" }).ifscUnconfirmed, true);
  });

  test("account number: digits only, 9 to 18, typed twice", async () => {
    assert.equal((await fields(body({ accountNumber: "12345678", confirmAccountNumber: "12345678" }))).accountNumber, "Account number must be 9 to 18 digits.");
    assert.equal((await fields(body({ accountNumber: "1234567890123456789", confirmAccountNumber: "1234567890123456789" }))).accountNumber, "Account number must be 9 to 18 digits.");
    assert.equal((await fields(body({ accountNumber: "50100abc456789", confirmAccountNumber: "50100abc456789" }))).accountNumber, "Account number must be 9 to 18 digits.");
    assert.equal((await fields(body({ confirmAccountNumber: "50100123456780" }))).confirmAccountNumber, "The account numbers don't match.");
  });

  test("branch address up to 300 characters", async () => {
    assert.match((await fields(body({ branch: "x".repeat(301) }))).branch, /300/);
  });

  test("purposes come from the company's list", async () => {
    const company = { ...COMPANY, bankAccountPurposes: [{ key: "salary", label: "Salary", active: true }, { key: "petty_cash", label: "Petty cash", active: true }] };
    assert.deepEqual((await validateRequest(company, body({ purposes: ["petty_cash"] }))).purposes, ["petty_cash"]);
    try {
      await validateRequest(company, body({ purposes: ["vendor"] }));
      assert.fail("vendor isn't in this company's list");
    } catch (error) {
      assert.match(error.fields.purposes, /company's list/);
    }
  });

  test("accounts saved before serial no. and GSTIN existed are flagged", () => {
    const account = publicAccount({ _id: "a1", holderName: "X", accountNumberLast4: "1234", approvalStatus: "approved", approvedAt: new Date() });
    assert.deepEqual(account.missing, ["serialNo", "gstRegistration"]);
  });
});

describe("addresses: optional GSTIN", async () => {
  const { saveLegalSection } = await import("../src/modules/organization/services/companyProfileService.js");
  const { default: Company } = await import("../src/modules/organization/models/Company.js");

  const save = async (gstRegistration) => {
    Company.findById = async () => ({ _id: COMPANY._id, get: () => undefined });
    CompanyRegistration.find = () => ({ select: () => ({ lean: async () => [{ _id: GST_ID }] }) });
    try {
      await saveLegalSection(COMPANY._id, { legalName: "", addresses: [{ type: "branch", line1: "", pin: "", gstRegistration }] }, "u1");
      return {};
    } catch (error) {
      return error.fields || {};
    }
  };

  test("a GSTIN of another company is refused", async () => {
    assert.match((await save("6b0ff0faa8204805106d41ff"))["addresses.0.gstRegistration"], /isn't one of this company's/);
  });

  test("the company's own GSTIN, or none, is accepted", async () => {
    const fields = await save(GST_ID);
    assert.equal(fields["addresses.0.line1"], "Enter address line 1.", "validation ran");
    assert.equal(fields["addresses.0.gstRegistration"], undefined);
    assert.equal((await save(""))["addresses.0.gstRegistration"], undefined);
  });
});
