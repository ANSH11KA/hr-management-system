// scripts/listPlaceholderEmails.js: which emails look like placeholders,
// and the script only reads.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

import { placeholderReason } from "../src/modules/users/services/placeholderEmail.js";

test("placeholders are caught", () => {
  for (const email of ["hr@demo.com", "a.b@Example.com", "x@sub.example.org", "noreply@nestnbest.in", "test@nestnbest.in", "dummy1@gmail.com", "me@host.test", "me@localhost", "nobody", "", null, "a@b"]) {
    assert.ok(placeholderReason(email), String(email));
  }
});

test("real-looking addresses pass", () => {
  for (const email of ["mayank.v@nestnbest.in", "asha.rao@gmail.com", "hr.team@company.co.in", "tester@outlook.com"]) {
    assert.equal(placeholderReason(email), "", email);
  }
});

test("setDevResetCode: hrms_dev only; the code comes from a hidden prompt, never an argument or the output", () => {
  const source = fs.readFileSync(new URL("../scripts-dev/setDevResetCode.mjs", import.meta.url), "utf8");
  assert.match(source, /const DB = "hrms_dev";/);
  assert.match(source, /uriDb !== DB \|\| process\.env\.EXPECTED_DB_NAME !== DB/);
  assert.match(source, /db\.databaseName !== DB/);
  assert.match(source, /readHidden\("6-digit code \(hidden\): "\)/);
  assert.match(source, /args\.length !== 1/); // only the email
  // The code is only hashed: never printed or logged.
  for (const line of source.split("\n").filter((l) => /console\.(log|error)|logger\.|stdout\.write/.test(l))) {
    assert.doesNotMatch(line, /\$\{(code|again)\}|\(\s*(code|again)\s*[,)]/, line.trim());
  }
  assert.match(source, /resetCodeHash: hashCode\(user\._id, code\)/);
});

test("the script only reads", () => {
  const source = fs.readFileSync(new URL("../src/scripts/listPlaceholderEmails.js", import.meta.url), "utf8");
  assert.doesNotMatch(source, /\b(update(One|Many)?|insert(One|Many)?|delete(One|Many)?|replaceOne|findOneAndUpdate|bulkWrite|save|create|drop\w*)\s*\(/);
  assert.match(source, /autoIndex", false/);
  assert.match(source, /autoCreate", false/);
});
