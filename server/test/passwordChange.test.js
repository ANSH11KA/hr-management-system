// Sign-in tokens issued before a password change are refused
// (middleware/auth.js, User.passwordChangedAt). No database: the user and
// employee lookups are mocked.
import { describe, test, mock, afterEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import jwt from "jsonwebtoken";
import User from "../src/modules/users/models/User.js";
import Employee from "../src/modules/employees/models/Employee.js";
import { issuedBeforePasswordChange, protect } from "../src/middleware/auth.js";

const SECRET = "password-change-test-secret";
process.env.JWT_SECRET = SECRET;
const ID = "64b000000000000000000001";

const thenable = (value) => ({ populate: () => thenable(value), then: (ok, ko) => Promise.resolve(value).then(ok, ko) });
const run = async (token, user) => {
  mock.method(User, "findById", () => thenable(user));
  mock.method(Employee, "findOne", () => thenable(null));
  const out = { status: 200, body: null, next: false };
  const res = { status(code) { out.status = code; return this; }, json(body) { out.body = body; return this; } };
  await protect({ headers: { authorization: `Bearer ${token}` } }, res, () => { out.next = true; });
  return out;
};
const tokenAt = (seconds) => jwt.sign({ id: ID, iat: seconds }, SECRET, { expiresIn: "1d" });
const now = Math.floor(Date.now() / 1000);

afterEach(() => mock.restoreAll());

describe("issuedBeforePasswordChange", () => {
  const changed = new Date(1_700_000_000_500);
  test("older token: refused; same second or later: accepted", () => {
    assert.equal(issuedBeforePasswordChange({ iat: 1_699_999_999 }, { passwordChangedAt: changed }), true);
    assert.equal(issuedBeforePasswordChange({ iat: 1_700_000_000 }, { passwordChangedAt: changed }), false);
    assert.equal(issuedBeforePasswordChange({ iat: 1_700_000_100 }, { passwordChangedAt: changed }), false);
  });
  test("never changed (existing users): every token counts", () => {
    assert.equal(issuedBeforePasswordChange({ iat: 1 }, { passwordChangedAt: null }), false);
    assert.equal(issuedBeforePasswordChange({ iat: 1 }, {}), false);
  });
  test("changed, but the token has no iat: refused", () => {
    assert.equal(issuedBeforePasswordChange({}, { passwordChangedAt: changed }), true);
  });
});

describe("protect", () => {
  test("a token from before the change gets 401", async () => {
    const out = await run(tokenAt(now - 600), { _id: ID, isActive: true, passwordChangedAt: new Date((now - 60) * 1000) });
    assert.equal(out.status, 401);
    assert.equal(out.next, false);
    assert.match(out.body.message, /sign-in details were changed/);
  });
  test("a token from after the change passes", async () => {
    const out = await run(tokenAt(now), { _id: ID, isActive: true, passwordChangedAt: new Date((now - 60) * 1000) });
    assert.equal(out.next, true);
  });
  test("a user who never changed it passes", async () => {
    const out = await run(tokenAt(now - 600), { _id: ID, isActive: true });
    assert.equal(out.next, true);
  });
  test("deactivation still wins", async () => {
    const out = await run(tokenAt(now), { _id: ID, isActive: false });
    assert.equal(out.status, 401);
  });
});

describe("every place that sets a password records when", () => {
  const read = (path) => fs.readFileSync(new URL(path, import.meta.url), "utf8");
  test("invite acceptance and the reset script set passwordChangedAt with the hash", () => {
    for (const path of ["../src/modules/auth/controllers/auth.js", "../src/scripts/resetPassword.js"]) {
      for (const line of read(path).split("\n").filter((l) => /passwordHash: await bcrypt\.hash/.test(l))) {
        assert.match(line, /passwordChangedAt: new Date\(\)/, `${path}: ${line.trim()}`);
      }
    }
  });
});
