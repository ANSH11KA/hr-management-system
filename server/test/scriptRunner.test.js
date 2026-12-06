// Every script that connects goes through config/runScript.js (script
// connection with timeouts, "Done. Disconnected.", exit codes), and the
// script connection options stay what the runner relies on. No database.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const read = (path) => fs.readFileSync(new URL(path, import.meta.url), "utf8");
const scripts = fs.readdirSync(new URL("../src/scripts/", import.meta.url)).filter((name) => name.endsWith(".js"));

describe("scripts", () => {
  test("every connecting script uses runScript; none connects or disconnects by hand", () => {
    const connecting = scripts.filter((name) => /runScript|connectDB|mongoose\.connect/.test(read(`../src/scripts/${name}`)));
    assert.ok(connecting.length >= 8, `found ${connecting.length}`);
    for (const name of connecting) {
      const source = read(`../src/scripts/${name}`);
      assert.match(source, /await runScript\(/, name);
      assert.doesNotMatch(source, /connectDB\(|mongoose\.connect\(|await mongoose\.disconnect\(/, name);
    }
  });

  test("the seed and the smoke test use the script connection and finishScript", () => {
    for (const path of ["../src/seed.js", "../scripts-dev/smoke.mjs"]) {
      const source = read(path);
      assert.match(source, /connectDB\(\{ script: true \}\)/, path);
      assert.match(source, /await finishScript\(\)/, path);
      assert.doesNotMatch(source, /mongoose\.connect\(/, path);
    }
  });

  test("runner: bounded disconnect, the closing line, exit code kept, optional watchdog", () => {
    const runner = read("../src/config/runScript.js");
    assert.match(runner, /connectDB\(\{ script: true \}\)/);
    assert.match(runner, /Promise\.race\(\[\s*mongoose\.disconnect\(\)/);
    assert.match(runner, /console\.log\("Done\. Disconnected\."\)/);
    assert.match(runner, /process\.exit\(process\.exitCode \?\? 0\)/);
    assert.match(runner, /process\.exitCode = 1/);
  });

  test("script connection: no warm pool, timeouts set; the API keeps its pool", () => {
    const db = read("../src/config/db.js");
    const options = db.match(/const SCRIPT_OPTIONS = \{([^}]*)\}/)?.[1] || "";
    assert.match(options, /minPoolSize: 0/);
    for (const key of ["serverSelectionTimeoutMS", "connectTimeoutMS", "socketTimeoutMS"]) assert.match(options, new RegExp(`${key}: \\d+`), key);
    assert.match(db, /script \? SCRIPT_OPTIONS : \{ minPoolSize: 12 \}/);
  });

  test("interactive scripts have no overall time limit", () => {
    assert.match(read("../src/scripts/resetPassword.js"), /timeoutMs: null/);
  });
});
