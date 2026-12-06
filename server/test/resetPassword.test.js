// src/scripts/resetPassword.js: its rules, and that it never prints the
// password and runs only on confirmed production.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

import { OLD_SEED_PASSWORD, parseResetArgs, resetPasswordError, resetTargetError } from "../src/modules/users/services/passwordReset.js";

const source = fs.readFileSync(new URL("../src/scripts/resetPassword.js", import.meta.url), "utf8");

describe("arguments", () => {
  test("one email, or --list-default alone", () => {
    assert.deepEqual(parseResetArgs([" Asha@Example.com "]), { mode: "reset", email: "asha@example.com" });
    assert.deepEqual(parseResetArgs(["--list-default"]), { mode: "list-default" });
    assert.match(parseResetArgs([]).error, /exactly one email/);
    assert.match(parseResetArgs(["a@b.co", "c@d.co"]).error, /exactly one email/);
    assert.match(parseResetArgs(["not-an-email"]).error, /isn't an email/);
    assert.match(parseResetArgs(["--list-default", "a@b.co"]).error, /takes no email/);
    assert.match(parseResetArgs(["--force", "a@b.co"]).error, /Unknown option --force/);
  });
});

describe("the new password", () => {
  const user = { email: "asha.rao@example.com", name: "Asha Rao" };
  test("typed twice, the same", () => {
    assert.equal(resetPasswordError("Blue-Harbour-42x", "Blue-Harbour-42y", user), "The two entries don't match.");
  });
  test("at least 12 characters", () => {
    assert.equal(resetPasswordError("Short-pass1", "Short-pass1", user), "Use at least 12 characters.");
    assert.equal(resetPasswordError("Blue-Harbour-42", "Blue-Harbour-42", user), "");
  });
  test("the app's rule too: a number, not the email or name; never the old demo password", () => {
    assert.match(resetPasswordError("Blue-Harbour-only", "Blue-Harbour-only", user), /number/);
    assert.match(resetPasswordError("asha.rao-2026-x", "asha.rao-2026-x", user), /email/);
    assert.match(resetPasswordError("Asha-Harbour-42", "Asha-Harbour-42", user), /name/);
    assert.equal(resetPasswordError(OLD_SEED_PASSWORD, OLD_SEED_PASSWORD, user), "That's the old demo password.");
  });
});

describe("the script", () => {
  test("on the dev database (default) or production confirmed through npm run prod; never a preset MONGO_URI", () => {
    assert.equal(resetTargetError("production"), "");
    assert.equal(resetTargetError("development"), "");
    assert.match(resetTargetError("preset"), /Unset MONGO_URI/);
    assert.match(resetTargetError(undefined), /npm run prod/);
    const connects = source.indexOf("await runScript(");
    assert.ok(connects > 0, "connects through runScript");
    assert.ok(source.indexOf("resetTargetError(ENV_TARGET)") < connects, "checked before connecting");
  });

  test("never prints the password", () => {
    const printing = source.split("\n").filter((line) => /console\.|stdout\.write/.test(line));
    assert.ok(printing.length > 3);
    // Neither variable is passed to or interpolated into any output.
    for (const line of printing) assert.doesNotMatch(line, /\$\{\s*(password|confirm)\b|\(\s*(password|confirm)\s*[,)]/, line.trim());
    assert.doesNotMatch(source, /setRawMode\(true\)[\s\S]*stdout\.write\(char/, "no echo");
  });

  test("hashes like the app (bcrypt, 10 rounds) and updates only that user by _id", () => {
    assert.match(source, /bcrypt\.hash\(password, 10\)/);
    assert.match(source, /updateOne\(\s*\{ _id: user\._id \}/);
    assert.doesNotMatch(source, /updateMany|deleteOne|deleteMany/);
  });

  test("--list-default only reads and prints emails", () => {
    const list = source.slice(source.indexOf("const listDefault"), source.indexOf("const reset ="));
    assert.doesNotMatch(list, /update|insert|delete|save\(/i);
    assert.match(list, /bcrypt\.compare\(OLD_SEED_PASSWORD, user\.passwordHash\)/);
    assert.match(list, /projection: \{ email: 1, passwordHash: 1 \}/);
  });
});
