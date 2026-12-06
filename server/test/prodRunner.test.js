// scripts-dev/prod.mjs starts its command without a shell (Node's DEP0190:
// a shell with an argument list isn't escaped). resolveCommand turns the
// two commands it is used with into a direct Node call.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { resolveCommand } from "../scripts-dev/resolveCommand.mjs";

const serverDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const node = "C:/node/node.exe";

describe("resolveCommand", () => {
  test("node (npm run prod): this Node executable, arguments untouched", () => {
    const args = ["src/scripts/resetPassword.js", "a b@x.com", "--list-default", "&& echo hi"];
    assert.deepEqual(resolveCommand("node", args, { dir: serverDir, execPath: node }), { file: node, args });
  });

  test("nodemon (npm run dev:prod): its bin script run by Node, no .cmd wrapper", () => {
    const resolved = resolveCommand("nodemon", ["src/app.js"], { dir: serverDir, execPath: node });
    assert.equal(resolved.file, node);
    assert.equal(resolved.args.at(-1), "src/app.js");
    assert.match(resolved.args[0].replace(/\\/g, "/"), /node_modules\/nodemon\/bin\/nodemon\.js$/);
    assert.ok(fs.existsSync(resolved.args[0]), "the bin script exists");
  });

  test("anything else is refused: unknown commands, paths, shell syntax", () => {
    for (const name of ["not-installed-xyz", "../evil", "cmd /c dir", "npm & calc", "", "@scope/pkg"]) {
      assert.equal(resolveCommand(name, [], { dir: serverDir, execPath: node }), null, name);
    }
  });

  test("prod.mjs spawns without a shell, and refuses before asking for the database name", () => {
    const source = fs.readFileSync(new URL("../scripts-dev/prod.mjs", import.meta.url), "utf8");
    assert.match(source, /spawn\(resolved\.file, resolved\.args, \{[^}]*shell: false/);
    assert.doesNotMatch(source, /shell: process\.platform/);
    assert.ok(source.indexOf("resolveCommand(command") < source.indexOf("Type the database name"), "checked before the prompt");
  });

  test("the npm scripts still use node and nodemon", () => {
    const { scripts } = JSON.parse(fs.readFileSync(path.join(serverDir, "package.json"), "utf8"));
    assert.equal(scripts.prod, "node scripts-dev/prod.mjs node");
    assert.equal(scripts["dev:prod"], "node scripts-dev/prod.mjs nodemon src/app.js");
  });
});
