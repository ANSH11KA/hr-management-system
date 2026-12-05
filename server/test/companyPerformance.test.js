// GET /organization/companies/:id performance work: the embedded-address
// migration runs only while it's needed, and the profiler is a no-op unless
// DB_PROFILE=1. No database.
import { describe, test } from "node:test";
import assert from "node:assert/strict";

import { needsAddressMigration } from "../src/modules/organization/services/companyProfileService.js";
import { DB_PROFILE, dbProfileMiddleware, profileStep } from "../src/shared/utils/dbProfiler.js";

describe("embedded address migration", () => {
  const embedded = { addressLine1: "12 MG Road", postalCode: "400093" };

  test("needed only for a company with an old embedded address that wasn't migrated", () => {
    assert.equal(needsAddressMigration({ address: embedded }), true);
    assert.equal(needsAddressMigration({ address: embedded, addressMigratedAt: null }), true);
  });

  test("not needed once migrated: no query on later loads", () => {
    assert.equal(needsAddressMigration({ address: embedded, addressMigratedAt: new Date("2026-12-05") }), false);
  });

  test("not needed without embedded content", () => {
    assert.equal(needsAddressMigration({}), false);
    assert.equal(needsAddressMigration({ address: { addressLine1: "  ", country: "India" } }), false);
  });
});

describe("DB profiler", () => {
  test("off by default", () => {
    assert.equal(DB_PROFILE, process.env.DB_PROFILE === "1");
  });

  test("profileStep just runs the function when off, including a thenable", async () => {
    if (DB_PROFILE) return;
    assert.equal(await profileStep("x", () => 42), 42);
    assert.equal(await profileStep("x", async () => "done"), "done");
    await assert.rejects(profileStep("x", async () => {
      throw new Error("boom");
    }), /boom/);
  });

  test("the middleware passes straight through when off", () => {
    if (DB_PROFILE) return;
    let called = false;
    dbProfileMiddleware({}, { on: () => assert.fail("no listener when off") }, () => {
      called = true;
    });
    assert.equal(called, true);
  });
});
