// Rate limits: the production defaults are pinned here, env overrides
// apply in development only, and production can only tighten them.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

import { RATE_LIMIT_DEFAULTS, rateLimitSettings } from "../src/config/rateLimits.js";

const quiet = { warn: () => {} };

describe("rate limit defaults (production values)", () => {
  test("haven't changed", () => {
    assert.deepEqual(JSON.parse(JSON.stringify(RATE_LIMIT_DEFAULTS)), {
      windowMinutes: 15,
      login: { limit: 20, skipSuccessfulRequests: true },
      invite: { limit: 30, skipSuccessfulRequests: false },
      dscReveal: { limit: 10, skipSuccessfulRequests: true },
      resetRequest: { limit: 10, skipSuccessfulRequests: false },
      resetRequestAccount: { limit: 5, skipSuccessfulRequests: false },
      resetCheck: { limit: 20, skipSuccessfulRequests: true },
      resetCheckAccount: { limit: 10, skipSuccessfulRequests: true },
      passwordChange: { limit: 5, skipSuccessfulRequests: true },
    });
    assert.ok(Object.isFrozen(RATE_LIMIT_DEFAULTS) && Object.isFrozen(RATE_LIMIT_DEFAULTS.login));
  });

  test("apply with no env at all", () => {
    const s = rateLimitSettings({}, quiet);
    assert.equal(s.windowMs, 15 * 60 * 1000);
    assert.equal(s.login.limit, 20);
    assert.equal(s.invite.limit, 30);
    assert.equal(s.dscReveal.limit, 10);
    assert.deepEqual(s.overridden, []);
  });

  test("the production env file sets none of the overrides", () => {
    const file = new URL("../.env.production.local", import.meta.url);
    if (!fs.existsSync(file)) return; // CI has no env files.
    const keys = fs
      .readFileSync(file, "utf8")
      .split(/\r?\n/)
      .map((line) => line.split("=")[0].trim());
    assert.equal(keys.filter((key) => key.startsWith("RATE_LIMIT_")).length, 0);
  });

  test("app.js takes every limit from the settings, none hard-coded", () => {
    const app = fs.readFileSync(new URL("../src/app.js", import.meta.url), "utf8");
    assert.match(app, /rateLimitSettings\(\)/);
    assert.doesNotMatch(app, /limit:\s*\d+/);
    assert.doesNotMatch(app, /windowMs:\s*\d/);
    for (const path of [
      "/api/auth/login",
      "/api/auth/manager-login",
      "/api/auth/invite",
      "/api/organization/companies/:id/dscs/:dscId/reveal",
      "/api/auth/password-reset/request",
      "/api/auth/password-reset/confirm",
      "/api/auth/change-password",
    ]) assert.ok(app.includes(`"${path}"`), path);
    // Both reset routes are limited per IP and per email; the change per user.
    assert.match(app, /"\/api\/auth\/password-reset\/request", limiter\(limits\.resetRequest,[^\n]*limiter\(limits\.resetRequestAccount,[^\n]*byEmail\)/);
    assert.match(app, /"\/api\/auth\/password-reset\/confirm", limiter\(limits\.resetCheck,[^\n]*limiter\(limits\.resetCheckAccount,[^\n]*byEmail\)/);
    assert.match(app, /"\/api\/auth\/change-password", limiter\(limits\.passwordChange,[^\n]*byUser\)/);
  });
});

describe("env overrides", () => {
  test("development may relax them", () => {
    const s = rateLimitSettings({ RATE_LIMIT_WINDOW_MINUTES: "1", RATE_LIMIT_LOGIN_MAX: "500", RATE_LIMIT_INVITE_MAX: "1000", RATE_LIMIT_DSC_REVEAL_MAX: "50" }, quiet);
    assert.equal(s.windowMs, 60 * 1000);
    assert.deepEqual([s.login.limit, s.invite.limit, s.dscReveal.limit], [500, 1000, 50]);
    assert.equal(s.overridden.length, 4);
  });

  test("invalid values fall back to the defaults, with a warning", () => {
    const warnings = [];
    const s = rateLimitSettings({ RATE_LIMIT_INVITE_MAX: "lots", RATE_LIMIT_LOGIN_MAX: "0", RATE_LIMIT_WINDOW_MINUTES: "-5" }, { warn: (m) => warnings.push(m) });
    assert.equal(s.invite.limit, 30);
    assert.equal(s.login.limit, 20);
    assert.equal(s.windowMinutes, 15);
    assert.equal(warnings.length, 3);
  });

  test("production ignores looser values but accepts stricter ones", () => {
    const warnings = [];
    const s = rateLimitSettings(
      { NODE_ENV: "production", RATE_LIMIT_WINDOW_MINUTES: "1", RATE_LIMIT_INVITE_MAX: "1000", RATE_LIMIT_LOGIN_MAX: "5" },
      { warn: (m) => warnings.push(m) }
    );
    assert.equal(s.windowMinutes, 15);
    assert.equal(s.invite.limit, 30);
    assert.equal(s.login.limit, 5);
    assert.equal(warnings.length, 2);
  });
});
