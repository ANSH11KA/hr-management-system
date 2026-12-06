// Local runs use the dev database unless production is confirmed.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

import { DEV_FILE, PROD_FILE, assertProductionConfirmed, envFileFor } from "../src/config/envTarget.js";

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

  test("the seed refuses the production target without --force", () => {
    assert.match(read("../src/seed.js"), /process\.env\.HRMS_TARGET === "production"\) && !force/);
  });

  test("the production runner asks for the database name and drops inherited connection settings", () => {
    const source = read("../scripts-dev/prod.mjs");
    assert.match(source, /Type the database name/);
    assert.match(source, /delete env\.MONGO_URI/);
    assert.match(source, /process\.stdin\.isTTY/);
  });
});
