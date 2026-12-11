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

test("the script only reads", () => {
  const source = fs.readFileSync(new URL("../src/scripts/listPlaceholderEmails.js", import.meta.url), "utf8");
  assert.doesNotMatch(source, /\b(update(One|Many)?|insert(One|Many)?|delete(One|Many)?|replaceOne|findOneAndUpdate|bulkWrite|save|create|drop\w*)\s*\(/);
  assert.match(source, /autoIndex", false/);
  assert.match(source, /autoCreate", false/);
});
