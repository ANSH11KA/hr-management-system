// src/scripts/checkDataKeys.js (logic in src/config/dataKeyCheck.js): classifies each stored value by the key that
// opens it, and prints counts only (never a value, id or key).
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";

import { check, classify, companyHash, keysFor, readKey } from "../src/config/dataKeyCheck.js";

const newKey = () => crypto.randomBytes(32);
const seal = (text, key) => {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const data = Buffer.concat([cipher.update(text, "utf8"), cipher.final()]);
  return [iv.toString("hex"), cipher.getAuthTag().toString("hex"), data.toString("hex")].join(":");
};

// The smallest stand-in for a MongoDB database the script needs.
const fakeDb = (collections) => ({
  collection: (name) => ({
    find: () => ({
      async *[Symbol.asyncIterator]() {
        for (const doc of collections[name] || []) yield doc;
      },
    }),
    countDocuments: async () => 0,
  }),
});

describe("checkDataKeys", () => {
  test("readKey: missing, invalid and valid keys", () => {
    assert.equal(readKey(undefined).state, "missing");
    assert.equal(readKey("  ").state, "missing");
    assert.equal(readKey(Buffer.alloc(16).toString("base64")).state, "invalid");
    assert.equal(readKey(newKey().toString("base64")).state, "ok");
  });

  test("classify: empty, plain text, own key, fallback key, neither", () => {
    const own = newKey();
    const fallback = newKey();
    const other = newKey();
    assert.equal(classify("", own, fallback).kind, "empty");
    assert.equal(classify(null, own, fallback).kind, "empty");
    assert.equal(classify(undefined, own, fallback).kind, "empty");
    assert.equal(classify("ABCDE1234F", own, fallback).kind, "plain");
    assert.equal(classify("a:b:c", own, fallback).kind, "plain");
    assert.equal(classify(seal("x", own), own, fallback).kind, "own");
    assert.equal(classify(seal("x", fallback), own, fallback).kind, "fallback");
    assert.equal(classify(seal("x", other), own, fallback).kind, "neither");
    assert.equal(classify(seal("x", own), null, null).kind, "neither");
  });

  test("keysFor: company fields fall back to EMPLOYEE_DATA_KEY; employee and DSC fields have no fallback", () => {
    const employee = newKey();
    const keys = keysFor({ EMPLOYEE_DATA_KEY: employee.toString("base64") });
    assert.equal(keys.company.own, undefined);
    assert.ok(keys.company.fallback.equals(employee));
    assert.equal(keys.employee.fallback, null);
    assert.equal(keys.dsc.fallback, null);
  });

  test("check: counts per field, the hash check, and nothing secret in the output", async () => {
    const employeeKey = newKey();
    const companyKey = newKey();
    const lostKey = newKey();
    const secrets = ["ABCDE1234F", "123456789012", "998877665544", "PASS-word-1", "PLAINPAN99"];
    const db = fakeDb({
      employees: [
        { _id: "id-one", personal: { panNumber: seal(secrets[0], employeeKey) }, bank: { accountNumber: seal(secrets[1], lostKey) } },
        { _id: "id-two", personal: { panNumber: secrets[4] }, bank: {} },
      ],
      companybankaccounts: [
        // Written while COMPANY_DATA_KEY was unset: opens with the fallback.
        { _id: "id-three", accountNumberEncrypted: seal(secrets[2], employeeKey), accountNumberHash: companyHash(secrets[2], employeeKey), pendingChange: null },
      ],
      companydscs: [{ _id: "id-four", tokenPasswordEncrypted: seal(secrets[3], newKey()) }],
    });
    const env = { EMPLOYEE_DATA_KEY: employeeKey.toString("base64"), COMPANY_DATA_KEY: companyKey.toString("base64") };
    const out = [];
    await check(db, env, (line) => out.push(line));
    const text = out.join("\n");
    const row = (field) => out.find((line) => line.startsWith(field)).trim().split(/\s{2,}/);

    assert.deepEqual(row("employees personal.panNumber"), ["employees personal.panNumber", "EMPLOYEE_DATA_KEY", "2", "0", "1", "1", "-", "0"]);
    assert.deepEqual(row("employees bank.accountNumber"), ["employees bank.accountNumber", "EMPLOYEE_DATA_KEY", "2", "1", "0", "0", "-", "1"]);
    assert.deepEqual(row("companybankaccounts accountNumberEncrypted"), ["companybankaccounts accountNumberEncrypted", "COMPANY_DATA_KEY", "1", "0", "0", "0", "1", "0"]);
    // No pending change on that account: not counted.
    assert.deepEqual(row("companybankaccounts pendingChange.accountNumberEncrypted").slice(2), ["0", "0", "0", "0", "0", "0"]);
    // DSC_SECRET_KEY not set here.
    assert.deepEqual(row("companydscs tokenPasswordEncrypted").slice(2), ["1", "0", "0", "no key", "-", "1"]);
    assert.match(text, /1 match the key that opened them, 0 differ, 0 have none \(of 1\)/);
    assert.match(text, /COMPANY_DATA_KEY set \(valid\) \(same as EMPLOYEE_DATA_KEY: no\)/);
    assert.match(text, /DSC_SECRET_KEY not set/);

    for (const secret of [...secrets, "id-one", "id-two", "id-three", "id-four", env.EMPLOYEE_DATA_KEY, env.COMPANY_DATA_KEY]) {
      assert.ok(!text.includes(secret), "printed something secret");
    }
  });

  test("the script only reads: no write, index or drop calls", async () => {
    const { readFileSync } = await import("node:fs");
    const source = readFileSync(new URL("../src/config/dataKeyCheck.js", import.meta.url), "utf8");
    const script = readFileSync(new URL("../src/scripts/checkDataKeys.js", import.meta.url), "utf8");
    // Every call on a collection is a read.
    const calls = [...source.matchAll(/collection\([^)]*\)\.(\w+)\(/g)].map((m) => m[1]);
    assert.ok(calls.length >= 3, `found ${calls.length}`);
    assert.deepEqual([...new Set(calls)].sort(), ["countDocuments", "find"]);
    assert.doesNotMatch(source, /dropDatabase|\.drop\(|createIndex|bulkWrite|\.save\(|insertOne|insertMany|updateOne|updateMany|deleteOne|deleteMany|findOneAnd/);
    assert.match(script, /autoIndex", false/);
    assert.match(script, /autoCreate", false/);
  });
});
