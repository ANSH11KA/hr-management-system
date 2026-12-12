// Security review S5: in production the API refuses to start without a
// JWT_SECRET of at least 32 characters; development and tests unaffected.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { jwtSecretProblem, MIN_JWT_SECRET_LENGTH } from "../src/config/secretCheck.js";

const serverDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const LONG = "a".repeat(MIN_JWT_SECRET_LENGTH);

describe("jwtSecretProblem", () => {
  test("production: missing, blank or short is refused", () => {
    assert.match(jwtSecretProblem({ NODE_ENV: "production" }), /not set/);
    assert.match(jwtSecretProblem({ NODE_ENV: "production", JWT_SECRET: "   " }), /not set/);
    assert.match(jwtSecretProblem({ NODE_ENV: "production", JWT_SECRET: "change_me" }), /too short \(9 characters/);
    assert.match(jwtSecretProblem({ NODE_ENV: "production", JWT_SECRET: LONG.slice(1) }), /too short/);
    assert.equal(jwtSecretProblem({ NODE_ENV: "production", JWT_SECRET: LONG }), null);
  });

  test("the message never contains the secret", () => {
    assert.ok(!jwtSecretProblem({ NODE_ENV: "production", JWT_SECRET: "hunter2" }).includes("hunter2"));
  });

  test("development and tests are not checked", () => {
    assert.equal(jwtSecretProblem({ NODE_ENV: "development" }), null);
    assert.equal(jwtSecretProblem({ NODE_ENV: "test", JWT_SECRET: "x" }), null);
    assert.equal(jwtSecretProblem({}), null);
  });
});

describe("the API process", () => {
  // As on Render: MONGO_URI in the environment (no env file is loaded). The
  // address is unreachable on purpose: the check must stop the process
  // before any connection.
  const start = (extra) =>
    spawnSync(process.execPath, ["src/app.js"], {
      cwd: serverDir,
      encoding: "utf8",
      timeout: 30000,
      env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, NODE_ENV: "production", MONGO_URI: "mongodb://127.0.0.1:1/never", LOG_LEVEL: "error", ...extra },
    });

  test("exits with code 1 when the secret is short, naming the problem but not the value", () => {
    const run = start({ JWT_SECRET: "short-secret-value" });
    assert.equal(run.status, 1, run.stderr || run.stdout);
    const out = `${run.stdout}${run.stderr}`;
    assert.match(out, /Refusing to start in production/);
    assert.match(out, /too short \(18 characters/);
    assert.ok(!out.includes("short-secret-value"));
  });

  test("exits with code 1 when the secret is missing", () => {
    const run = start({});
    assert.equal(run.status, 1, run.stderr || run.stdout);
    assert.match(`${run.stdout}${run.stderr}`, /JWT_SECRET is not set/);
  });
});
