// Local runs use the dev database unless production is confirmed.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

import { DEV_FILE, PROD_FILE, assertProductionConfirmed, envFileFor, seedRefusal } from "../src/config/envTarget.js";

const read = (path) => fs.readFileSync(new URL(path, import.meta.url), "utf8");

describe("which env file", () => {
  test("development by default", () => {
    assert.deepEqual(envFileFor({}), { file: DEV_FILE, target: "development" });
    assert.deepEqual(envFileFor({ HRMS_TARGET: "development" }), { file: DEV_FILE, target: "development" });
  });

  test("production only when asked for", () => {
    assert.deepEqual(envFileFor({ HRMS_TARGET: "production" }), { file: PROD_FILE, target: "production" });
    assert.throws(() => envFileFor({ HRMS_TARGET: "prod" }), /must be "development" or "production"/);
  });

  test("hosts that set MONGO_URI themselves load no file", () => {
    assert.deepEqual(envFileFor({ MONGO_URI: "mongodb://h/hrms" }), { file: null, target: "preset" });
  });

  test("production needs the confirmed database name", () => {
    assert.throws(() => assertProductionConfirmed({}, "hrms"), /without confirmation/);
    assert.throws(() => assertProductionConfirmed({ HRMS_PROD_CONFIRMED: "hrms_dev" }, "hrms"), /without confirmation/);
    assert.doesNotThrow(() => assertProductionConfirmed({ HRMS_PROD_CONFIRMED: "hrms" }, "hrms"));
  });
});

describe("the seed: development databases only, no override", () => {
  const dev = { EXPECTED_DB_NAME: "hrms_dev" };

  test("runs on the dev database named in EXPECTED_DB_NAME", () => {
    assert.equal(seedRefusal(dev, "hrms_dev"), "");
  });

  test("never on production, whatever else is set", () => {
    assert.match(seedRefusal({ ...dev, HRMS_TARGET: "production" }, "hrms_dev"), /never runs against production/);
    assert.match(seedRefusal({ ...dev, NODE_ENV: "production" }, "hrms_dev"), /never runs against production/);
    assert.match(seedRefusal({ EXPECTED_DB_NAME: "hrms" }, "hrms"), /never runs against "hrms"/);
    assert.match(seedRefusal({ HRMS_PROD_CONFIRMED: "hrms", HRMS_TARGET: "production" }, "hrms"), /never/);
  });

  test("not without EXPECTED_DB_NAME (Render, or MONGO_URI set by hand), nor on another database", () => {
    assert.match(seedRefusal({}, "hrms_dev"), /only runs on a development database/);
    assert.match(seedRefusal(dev, "hrms_staging"), /only runs on a development database/);
  });
});

describe("entry points", () => {
  const entries = ["../src/app.js", "../src/seed.js", ...fs.readdirSync(new URL("../src/scripts/", import.meta.url)).map((f) => `../src/scripts/${f}`)];

  test("every entry point loads config/loadEnv.js, none loads .env directly", () => {
    for (const entry of entries) {
      const source = read(entry);
      assert.match(source, /import "\.{1,2}\/config\/loadEnv\.js";/, entry);
      assert.doesNotMatch(source, /dotenv\/config|dotenv\.config\(/, entry);
    }
  });

  test("npm scripts: dev is the default, production only through scripts-dev/prod.mjs", () => {
    const { scripts } = JSON.parse(read("../package.json"));
    assert.equal(scripts.dev, "nodemon src/app.js");
    assert.match(scripts["dev:prod"], /^node scripts-dev\/prod\.mjs /);
    assert.match(scripts.prod, /^node scripts-dev\/prod\.mjs /);
    for (const [name, command] of Object.entries(scripts)) {
      if (name === "dev:prod" || name === "prod") continue;
      assert.doesNotMatch(command, /\.env\.production|HRMS_TARGET/, name);
    }
  });

  test("the seed checks seedRefusal before connecting, refuses --force, and has no fixed password", () => {
    const seed = read("../src/seed.js");
    const connects = seed.indexOf("connectDB({ script: true })");
    assert.ok(connects > 0, "connects through the script connection");
    assert.ok(seed.indexOf("seedRefusal(process.env") < connects, "checked before connecting");
    assert.match(seed, /args\.includes\("--force"\)\) \{\s*console\.error\(`Refusing to seed/);
    assert.match(seed, /crypto\.randomBytes\(/);
    assert.doesNotMatch(seed, /bcrypt\.hash\("/, "no literal password");
  });

  test("the smoke script reads the demo password from DEMO_PASSWORD (optional), never a literal", () => {
    const smoke = read("../scripts-dev/smoke.mjs");
    assert.match(smoke, /const DEMO_PASSWORD = process\.env\.DEMO_PASSWORD \|\| "";/);
    assert.match(smoke, /password: DEMO_PASSWORD \}/);
    assert.doesNotMatch(smoke, /Password@123/);
    // Without a working DEMO_PASSWORD the demo accounts get a session signed
    // with the dev JWT_SECRET, after the hrms_dev-only guard.
    assert.match(smoke, /jwt\.sign\(\{ id: String\(user\._id\) \}, process\.env\.JWT_SECRET/);
    assert.ok(smoke.indexOf("Refusing to run: the smoke test only runs against") < smoke.indexOf("jwt.sign("), "guard first");
  });

  test("the production runner asks for the database name and drops inherited connection settings", () => {
    const source = read("../scripts-dev/prod.mjs");
    assert.match(source, /Type the database name/);
    assert.match(source, /delete env\.MONGO_URI/);
    assert.match(source, /process\.stdin\.isTTY/);
  });
});
