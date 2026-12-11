// Forgot password (6-digit code) and Change my password
// (docs/PASSWORD_RESET.md). The database, clock and email channel are
// replaced by in-memory fakes.
import { describe, test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";

import express from "express";
import rateLimit from "express-rate-limit";
import jwt from "jsonwebtoken";

process.env.JWT_SECRET ||= "test-secret-test-secret-test-secret-123";

const {
  passwordDeps,
  requestResetCode,
  resetWithCode,
  changeOwnPassword,
  hashCode,
  makeCode,
  MAX_CODE_TRIES,
  RESET_REQUESTED,
  RESET_CODE_FAILED,
} = await import("../src/modules/auth/services/passwordService.js");
const { accountChannel, emailChannel, resetCodeMessage } = await import("../src/modules/auth/services/accountChannel.js");
const { changePassword } = await import("../src/modules/auth/controllers/password.js");
const { issuedBeforePasswordChange } = await import("../src/middleware/auth.js");
const { redact, redactText } = await import("../src/shared/utils/logger.js");
const { byEmail, byUser } = await import("../src/config/rateLimitKeys.js");
const { rateLimitSettings, RATE_LIMIT_DEFAULTS } = await import("../src/config/rateLimits.js");

// ---------- fakes ----------
let users;
let sent;
let audits;
let clock;
const original = { ...passwordDeps };
const originalChannel = accountChannel.current;

const fieldMatches = (value, cond) => {
  if (cond && typeof cond === "object" && !(cond instanceof Date)) {
    if ("$gt" in cond) return value != null && new Date(value).getTime() > new Date(cond.$gt).getTime();
    if ("$lt" in cond) return (value ?? 0) < cond.$lt;
    if ("$ne" in cond) return value !== cond.$ne;
  }
  return String(value) === String(cond);
};
const fakeUpdate = async (filter, update) => {
  const user = users.find((u) => Object.entries(filter).every(([k, c]) => fieldMatches(u[k], c)));
  if (!user) return null;
  Object.assign(user, update.$set || {});
  for (const [k, n] of Object.entries(update.$inc || {})) user[k] = (user[k] || 0) + n;
  for (const k of Object.keys(update.$unset || {})) delete user[k];
  return { _id: user._id };
};
const settle = () => new Promise((resolve) => setImmediate(resolve));

const person = (over = {}) => ({
  _id: `u${users.length + 1}`,
  name: "Asha Rao",
  email: "asha.rao@example.com",
  isActive: true,
  passwordHash: "h:OldPassw0rd!",
  ...over,
});

beforeEach(() => {
  users = [];
  sent = [];
  audits = [];
  clock = new Date("2026-12-11T10:00:00Z");
  Object.assign(passwordDeps, {
    now: () => new Date(clock),
    findByEmail: async (email) => structuredClone(users.find((u) => u.email === email) || null),
    findById: async (id) => structuredClone(users.find((u) => u._id === id) || null),
    update: fakeUpdate,
    audit: async (entry) => audits.push(entry),
    hashPassword: async (p) => `h:${p}`,
    checkPassword: async (p, h) => h === `h:${p}`,
  });
  accountChannel.current = { name: "test", send: async (message) => sent.push(message) };
});
afterEach(() => {
  Object.assign(passwordDeps, original);
  accountChannel.current = originalChannel;
});

// The code from the last message sent (as the person would read it).
const lastCode = () => sent.at(-1).text.match(/\b(\d{6})\b/)[1];
const askCode = async (email = "asha.rao@example.com") => {
  await requestResetCode({ email });
  await settle();
  return lastCode();
};
const failsWith = async (promise, message) => {
  await assert.rejects(promise, (error) => {
    assert.equal(error.statusCode, 400);
    assert.equal(error.message, message);
    return true;
  });
};

// ---------- asking for a code ----------
describe("asking for a code", () => {
  test("an active account: a 6-digit code goes to its own email; only an HMAC of it is stored", async () => {
    users.push(person());
    const result = await requestResetCode({ email: "  Asha.Rao@Example.com " });
    await settle();
    assert.deepEqual(result, { message: RESET_REQUESTED });
    assert.equal(sent.length, 1);
    assert.equal(sent[0].user.email, "asha.rao@example.com");
    const code = lastCode();
    assert.match(code, /^\d{6}$/);
    const stored = users[0];
    assert.equal(stored.resetCodeHash, hashCode(stored._id, code));
    assert.match(stored.resetCodeHash, /^[0-9a-f]{64}$/);
    assert.ok(!JSON.stringify(stored).includes(code), "the code itself is stored nowhere");
    assert.equal(stored.resetExpiresAt.getTime(), clock.getTime() + 10 * 60000);
    assert.equal(stored.resetAttempts, 0);
    assert.equal(audits[0].action, "reset_code_sent");
    assert.ok(!JSON.stringify(audits).includes(code));
    assert.ok(!JSON.stringify(result).includes(code));
  });

  test("unknown, inactive or email-less accounts: the identical answer, and nothing is sent", async () => {
    users.push(person({ email: "gone@example.com", isActive: false }));
    const answers = [
      await requestResetCode({ email: "nobody@example.com" }),
      await requestResetCode({ email: "gone@example.com" }),
    ];
    users.push(person());
    answers.push(await requestResetCode({ email: "asha.rao@example.com" }));
    await settle();
    assert.equal(new Set(answers.map((a) => JSON.stringify(a))).size, 1);
    assert.equal(sent.length, 1);
  });

  test("timing: the same work whether or not the account exists, and the answer doesn't wait for the email", async () => {
    users.push(person());
    users.push(person({ _id: "u2", email: "gone@example.com", isActive: false }));
    const work = async (email) => {
      const calls = { find: 0, update: 0, hits: 0 };
      const { findByEmail, update } = passwordDeps;
      passwordDeps.findByEmail = async (e) => ((calls.find += 1), findByEmail(e));
      passwordDeps.update = async (f, u) => {
        calls.update += 1;
        const r = await update(f, u);
        if (r) calls.hits += 1;
        return r;
      };
      try {
        await requestResetCode({ email });
      } finally {
        Object.assign(passwordDeps, { findByEmail, update });
      }
      return calls;
    };
    // An email that never finishes sending: the answer still comes.
    accountChannel.current = { name: "stuck", send: () => new Promise(() => {}) };
    const real = await work("asha.rao@example.com");
    const unknown = await work("nobody@example.com");
    const inactive = await work("gone@example.com");
    for (const calls of [real, unknown, inactive]) assert.deepEqual({ find: calls.find, update: calls.update }, { find: 1, update: 1 });
    assert.equal(real.hits, 1);
    assert.equal(unknown.hits + inactive.hits, 0, "nothing is written for them");
    assert.equal(users[1].resetCodeHash, undefined);
  });

  test("no email: 400", async () => {
    await assert.rejects(requestResetCode({ email: "  " }), { statusCode: 400 });
  });

  test("codes are 6 digits, zero-padded", () => {
    assert.equal(makeCode(() => 42), "000042");
    assert.equal(makeCode(() => 999999), "999999");
  });

  test("the hash depends on the secret and the user: a stored hash can't be checked without the secret", () => {
    assert.notEqual(hashCode("u1", "123456", "a"), hashCode("u1", "123456", "b"));
    assert.notEqual(hashCode("u1", "123456", "a"), hashCode("u2", "123456", "a"));
  });
});

// ---------- using a code ----------
describe("using a code", () => {
  test("the right code and a good password: password set, sessions ended, invite and code cleared, notice sent, audited", async () => {
    users.push(person({ inviteTokenHash: "x", inviteExpiresAt: new Date(), mustSetPassword: true }));
    const code = await askCode();
    const tokenBefore = { iat: Math.floor(clock.getTime() / 1000) - 60 };
    clock = new Date(clock.getTime() + 60000);
    const result = await resetWithCode({ email: "asha.rao@example.com", resetCode: code, password: "NewPassw0rd!" });
    await settle();
    const user = users[0];
    assert.equal(user.passwordHash, "h:NewPassw0rd!");
    assert.equal(user.passwordChangedAt.getTime(), clock.getTime());
    assert.equal(user.mustSetPassword, false);
    for (const key of ["resetCodeHash", "resetExpiresAt", "inviteTokenHash", "inviteExpiresAt"]) assert.equal(user[key], undefined, key);
    assert.ok(issuedBeforePasswordChange(tokenBefore, user), "a session from before the reset no longer works");
    assert.equal(sent.at(-1).subject, "Your HRMS password was changed");
    assert.deepEqual(audits.map((a) => a.action), ["reset_code_sent", "reset_by_code"]);
    assert.ok(!JSON.stringify({ result, audits }).includes(code));
    assert.ok(!JSON.stringify({ result, audits }).includes("NewPassw0rd!"));
  });

  test("single use: the same code a second time fails", async () => {
    users.push(person());
    const code = await askCode();
    await resetWithCode({ email: "asha.rao@example.com", resetCode: code, password: "NewPassw0rd!" });
    await failsWith(resetWithCode({ email: "asha.rao@example.com", resetCode: code, password: "Another1pass" }), RESET_CODE_FAILED);
    assert.equal(users[0].passwordHash, "h:NewPassw0rd!");
  });

  test("expiry: after 10 minutes the code fails", async () => {
    users.push(person());
    const code = await askCode();
    clock = new Date(clock.getTime() + 10 * 60000 + 1000);
    await failsWith(resetWithCode({ email: "asha.rao@example.com", resetCode: code, password: "NewPassw0rd!" }), RESET_CODE_FAILED);
    assert.equal(users[0].passwordHash, "h:OldPassw0rd!");
  });

  test("a new request cancels the previous code", async () => {
    users.push(person());
    const first = await askCode();
    let second = await askCode();
    while (second === first) second = await askCode(); // one in a million
    await failsWith(resetWithCode({ email: "asha.rao@example.com", resetCode: first, password: "NewPassw0rd!" }), RESET_CODE_FAILED);
    await resetWithCode({ email: "asha.rao@example.com", resetCode: second, password: "NewPassw0rd!" });
  });

  test(`${MAX_CODE_TRIES} wrong codes: the code is dead, even the right one fails; a new code works`, async () => {
    users.push(person());
    const code = await askCode();
    const wrong = code === "000000" ? "111111" : "000000";
    for (let i = 0; i < MAX_CODE_TRIES; i += 1) {
      await failsWith(resetWithCode({ email: "asha.rao@example.com", resetCode: wrong, password: "NewPassw0rd!" }), RESET_CODE_FAILED);
    }
    assert.equal(users[0].resetAttempts, MAX_CODE_TRIES);
    await failsWith(resetWithCode({ email: "asha.rao@example.com", resetCode: code, password: "NewPassw0rd!" }), RESET_CODE_FAILED);
    const fresh = await askCode();
    await resetWithCode({ email: "asha.rao@example.com", resetCode: fresh, password: "NewPassw0rd!" });
  });

  test("unknown emails, inactive accounts and malformed codes get the same answer as a wrong code", async () => {
    users.push(person({ email: "gone@example.com", isActive: false, resetCodeHash: "x", resetExpiresAt: new Date(clock.getTime() + 60000) }));
    await failsWith(resetWithCode({ email: "nobody@example.com", resetCode: "123456", password: "NewPassw0rd!" }), RESET_CODE_FAILED);
    await failsWith(resetWithCode({ email: "gone@example.com", resetCode: "123456", password: "NewPassw0rd!" }), RESET_CODE_FAILED);
    await failsWith(resetWithCode({ email: "nobody@example.com", resetCode: "12ab", password: "NewPassw0rd!" }), RESET_CODE_FAILED);
  });

  test("the invite's password rules apply, the current password is refused, and neither uses up a try", async () => {
    users.push(person());
    const code = await askCode();
    for (const [password, message] of [
      ["short1", "Use at least 8 characters."],
      ["onlyletters", "Use letters and at least one number."],
      ["asha.rao99x", "Don't use your email address in the password."],
      ["OldPassw0rd!", "Choose a password different from your current one."],
    ]) {
      await assert.rejects(resetWithCode({ email: "asha.rao@example.com", resetCode: code, password }), (error) => {
        assert.equal(error.message, message);
        assert.deepEqual(error.fields, { password: message });
        return true;
      });
    }
    assert.equal(users[0].resetAttempts, 0);
    await resetWithCode({ email: "asha.rao@example.com", resetCode: code, password: "NewPassw0rd!" });
  });
});

// ---------- change my password ----------
describe("Change my password", () => {
  test("wrong current password: 400 and nothing changes", async () => {
    users.push(person());
    await assert.rejects(changeOwnPassword({ userId: "u1", currentPassword: "nope", newPassword: "NewPassw0rd!" }), (error) => {
      assert.equal(error.statusCode, 400); // not 401: the client would sign out on 401
      assert.deepEqual(error.fields, { currentPassword: "Your current password isn't right." });
      return true;
    });
    assert.equal(users[0].passwordHash, "h:OldPassw0rd!");
  });

  test("rules, the same password and a confirmation that doesn't match are refused", async () => {
    users.push(person());
    const change = (newPassword, confirmPassword) => changeOwnPassword({ userId: "u1", currentPassword: "OldPassw0rd!", newPassword, confirmPassword });
    await assert.rejects(change("short1"), { message: "Use at least 8 characters." });
    await assert.rejects(change("OldPassw0rd!"), { message: "Choose a password different from your current one." });
    await assert.rejects(change("NewPassw0rd!", "NewPassw0rd?"), { message: "The new passwords don't match." });
  });

  test("success: other sessions end, this one gets a new token that still works; notice and audit", async () => {
    users.push(person());
    const oldToken = jwt.decode(jwt.sign({ id: "u1", iat: Math.floor(Date.now() / 1000) - 120 }, process.env.JWT_SECRET));
    passwordDeps.now = () => new Date();
    const res = fakeRes();
    await changePassword(
      { user: { _id: "u1" }, body: { currentPassword: "OldPassw0rd!", newPassword: "NewPassw0rd!", confirmPassword: "NewPassw0rd!" } },
      res,
      (e) => { throw e; }
    );
    await settle();
    const user = users[0];
    assert.equal(user.passwordHash, "h:NewPassw0rd!");
    assert.ok(issuedBeforePasswordChange(oldToken, user), "the older session is refused");
    assert.ok(!issuedBeforePasswordChange(jwt.decode(res.body.token), user), "the new token for this session works");
    assert.equal(sent.at(-1).subject, "Your HRMS password was changed");
    assert.equal(audits.at(-1).action, "password_changed");
    assert.ok(!JSON.stringify(res.body).includes("NewPassw0rd!"));
  });

  test("HR or a manager can't change someone else's password through it: only req.user is touched", async () => {
    users.push(person({ _id: "hr1", email: "hr@example.com", name: "Helen Hr", passwordHash: "h:HrPassw0rd!" }));
    users.push(person({ _id: "e1", email: "emp@example.com", name: "Eve Emp", passwordHash: "h:EmpPassw0rd!" }));
    const res = fakeRes();
    await changePassword(
      { user: { _id: "hr1" }, body: { userId: "e1", email: "emp@example.com", _id: "e1", currentPassword: "HrPassw0rd!", newPassword: "Chosen4you!" } },
      res,
      (e) => { throw e; }
    );
    assert.equal(users.find((u) => u._id === "e1").passwordHash, "h:EmpPassw0rd!");
    assert.equal(users.find((u) => u._id === "hr1").passwordHash, "h:Chosen4you!");
  });

  test("HR asking for someone else's code learns nothing: the code goes only to that person's email", async () => {
    users.push(person({ _id: "e1", email: "emp@example.com", name: "Eve Emp" }));
    const answer = await requestResetCode({ email: "emp@example.com" });
    await settle();
    const code = lastCode();
    assert.deepEqual(answer, { message: RESET_REQUESTED });
    assert.equal(sent.length, 1);
    assert.equal(sent[0].user.email, "emp@example.com");
    assert.ok(!JSON.stringify(answer).includes(code));
  });
});

const fakeRes = () => {
  const res = { statusCode: 200, body: null };
  res.status = (code) => ((res.statusCode = code), res);
  res.json = (body) => ((res.body = body), res);
  return res;
};

// ---------- what goes out ----------
describe("messages and logs", () => {
  test("the email channel sends to the account's own address; the log transport never holds the text", async () => {
    const lines = [];
    const { logTransport } = await import("../src/modules/notifications/services/emailTransport.js");
    const channel = emailChannel(logTransport((line) => lines.push(line)));
    await channel.send({ user: { email: "asha.rao@example.com" }, ...resetCodeMessage("482913", { origin: "https://hr.example" }) });
    assert.equal(lines.length, 1);
    assert.ok(!lines[0].includes("482913"));
    assert.ok(!lines[0].includes("asha.rao@"));
  });

  test("the logger redacts reset codes and passwords, by key and in text", () => {
    const out = JSON.stringify(redact({ resetCode: "482913", newPassword: "x", currentPassword: "y", resetCodeHash: "z", body: { reset_code: "1" } }));
    for (const secret of ["482913", '"x"', '"y"', '"z"', '"1"']) assert.ok(!out.includes(secret), secret);
    assert.ok(!redactText("Your code is 482913").includes("482913"));
    assert.ok(!redactText("resetCode=482913").includes("482913"));
    assert.ok(!redactText('reset_code: "482913"').includes("482913"));
    assert.ok(!redactText("otp=482913").includes("482913"));
  });

  test("other numbers stay readable: MongoDB error codes, counts, ports", () => {
    for (const text of [
      "MongoServerError: E11000 duplicate key error collection: hrms.users index: email_1, code: 11000",
      "{ code: 11000, codeName: 'DuplicateKey' }",
      "error code=13 Unauthorized",
      "status code: 429",
      "listening on 5004; 120000 ms timeout",
      "code: 123456", // a bare "code:" isn't a reset code
    ]) {
      assert.equal(redactText(text), text, text);
    }
    assert.equal(redact({ code: 11000, statusCode: 409 }).code, 11000);
  });
});

// ---------- rate limits ----------
describe("rate limits", () => {
  test("production values for the new limits are pinned", () => {
    const pick = (k) => ({ ...RATE_LIMIT_DEFAULTS[k] });
    assert.deepEqual(
      ["resetRequest", "resetRequestAccount", "resetCheck", "resetCheckAccount", "passwordChange"].map(pick),
      [
        { limit: 10, skipSuccessfulRequests: false },
        { limit: 5, skipSuccessfulRequests: false },
        { limit: 20, skipSuccessfulRequests: true },
        { limit: 10, skipSuccessfulRequests: true },
        { limit: 5, skipSuccessfulRequests: true },
      ]
    );
    const prod = rateLimitSettings({ NODE_ENV: "production", RATE_LIMIT_RESET_REQUEST_ACCOUNT_MAX: "50", RATE_LIMIT_RESET_CHECK_MAX: "3" }, { warn: () => {} });
    assert.equal(prod.resetRequestAccount.limit, 5, "production can't loosen");
    assert.equal(prod.resetCheck.limit, 3, "production can tighten");
  });

  test("per-account keys: by email (case and spaces ignored), by the token's user; else the IP", () => {
    const ip = { ip: "10.0.0.1", headers: {} };
    assert.equal(byEmail({ ...ip, body: { email: " A@B.com" } }), byEmail({ ...ip, ip: "10.9.9.9", body: { email: "a@b.com" } }));
    assert.notEqual(byEmail({ ...ip, body: { email: "a@b.com" } }), byEmail({ ...ip, body: { email: "c@b.com" } }));
    assert.match(byEmail({ ...ip, body: {} }), /^ip:/);
    assert.ok(!byEmail({ ...ip, body: { email: "a@b.com" } }).includes("a@b.com"), "no address kept");
    const token = jwt.sign({ id: "user-1" }, process.env.JWT_SECRET);
    assert.equal(byUser({ ...ip, headers: { authorization: `Bearer ${token}` } }), byUser({ ip: "10.9.9.9", headers: { authorization: `Bearer ${token}` } }));
    assert.match(byUser({ ...ip, headers: { authorization: `Bearer ${token}` } }), /^user:/);
    assert.match(byUser(ip), /^ip:/);
  });

  test("byUser: a forged, expired or garbled token counts against the IP, never the user it names", () => {
    const req = (token) => ({ ip: "10.0.0.7", headers: { authorization: `Bearer ${token}` } });
    const forged = jwt.sign({ id: "victim" }, "not-the-secret");
    const expired = jwt.sign({ id: "victim", exp: Math.floor(Date.now() / 1000) - 10 }, process.env.JWT_SECRET);
    const unsigned = `${Buffer.from('{"alg":"none"}').toString("base64url")}.${Buffer.from('{"id":"victim"}').toString("base64url")}.`;
    for (const token of [forged, expired, unsigned, "garbage"]) assert.match(byUser(req(token)), /^ip:/, token.slice(0, 12));
  });

  test("byUser: forged tokens with another user's id don't use up that user's Change my password limit", async () => {
    const limit = RATE_LIMIT_DEFAULTS.passwordChange.limit;
    const app = express();
    app.set("trust proxy", true);
    app.use("/c", rateLimit({ windowMs: 60000, limit, keyGenerator: byUser, skipSuccessfulRequests: true, standardHeaders: true, legacyHeaders: false }));
    // Fails (400) unless the header carries the victim's real token.
    const real = jwt.sign({ id: "victim" }, process.env.JWT_SECRET);
    app.post("/c", (req, res) => res.status(req.headers.authorization === `Bearer ${real}` ? 200 : 400).json({}));
    const server = http.createServer(app).listen(0);
    const port = server.address().port;
    const post = (token, ip) => fetch(`http://127.0.0.1:${port}/c`, { method: "POST", headers: { Authorization: `Bearer ${token}`, "X-Forwarded-For": ip } }).then((r) => r.status);
    try {
      const forged = jwt.sign({ id: "victim" }, "attacker-key");
      const attacker = [];
      for (let i = 0; i < limit + 3; i += 1) attacker.push(await post(forged, "10.6.6.6"));
      assert.equal(attacker.at(-1), 429, "the attacker's own IP is limited");
      assert.equal(await post(real, "10.1.1.1"), 200, "the victim is not");
    } finally {
      server.close();
    }
  });

  test("the per-email limit answers 429 after 5 requests for one email, from any IP; other emails go on", async () => {
    const app = express();
    app.set("trust proxy", true);
    app.use(express.json());
    app.use("/r", rateLimit({ windowMs: 60000, limit: RATE_LIMIT_DEFAULTS.resetRequestAccount.limit, keyGenerator: byEmail, standardHeaders: true, legacyHeaders: false }));
    app.post("/r", (req, res) => res.json({ message: RESET_REQUESTED }));
    const server = http.createServer(app).listen(0);
    const port = server.address().port;
    const post = (email, ip) =>
      fetch(`http://127.0.0.1:${port}/r`, { method: "POST", headers: { "Content-Type": "application/json", "X-Forwarded-For": ip }, body: JSON.stringify({ email }) }).then((r) => r.status);
    try {
      const statuses = [];
      for (let i = 0; i < 6; i += 1) statuses.push(await post("asha@example.com", `10.0.0.${i + 1}`));
      assert.deepEqual(statuses, [200, 200, 200, 200, 200, 429]);
      assert.equal(await post("other@example.com", "10.0.0.1"), 200);
    } finally {
      server.close();
    }
  });
});
