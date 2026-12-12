// Runs a command against the PRODUCTION database, after confirmation:
//   npm run dev:prod                       the API (nodemon) on production
//   npm run prod -- src/scripts/x.js ...   a script on production
//
// Reads server/.env.production.local, prints the database name (never the
// connection string) and which code this is (branch, and whether it is
// origin/main, with a warning when not: gitState.mjs), then asks you to
// type the database name. Only then starts the
// command, with HRMS_TARGET=production and HRMS_PROD_CONFIRMED=<name>;
// config/loadEnv.js refuses production without them.
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline/promises";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";

import { PROD_FILE } from "../src/config/envTarget.js";
import { dbNameFromUri } from "../src/config/dbGuard.js";
import { resolveCommand } from "./resolveCommand.mjs";
import { describeGitState, readGitState } from "./gitState.mjs";

const serverDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const [command, ...args] = process.argv.slice(2);
if (!command) {
  console.error("Usage: node scripts-dev/prod.mjs <command> [args...]");
  process.exit(2);
}

// Without a shell (resolveCommand.mjs).
const resolved = resolveCommand(command, args, { dir: serverDir });
if (!resolved) {
  console.error(`Can't run "${command}": use node or an installed package's command (e.g. nodemon).`);
  process.exit(2);
}

const file = path.join(serverDir, PROD_FILE);
if (!fs.existsSync(file)) {
  console.error(`${PROD_FILE} not found in server/.`);
  process.exit(1);
}
const uri = dotenv.parse(fs.readFileSync(file)).MONGO_URI;
if (!uri) {
  console.error(`MONGO_URI is missing in ${PROD_FILE}.`);
  process.exit(1);
}
const dbName = dbNameFromUri(uri);

console.log("");
console.log("  PRODUCTION");
console.log(`  Database: ${dbName}`);
console.log(`  Command:  ${[command, ...args].join(" ")}`);
const code = describeGitState(readGitState(serverDir));
for (const line of code.lines) console.log(`  ${line}`);
if (!code.ok) console.log("  Type the database name only if you mean to run this code on production.");
console.log("");

if (!process.stdin.isTTY) {
  console.error("Refusing: confirmation needs an interactive terminal.");
  process.exit(1);
}
const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const answer = (await rl.question(`  Type the database name (${dbName}) to continue: `)).trim();
rl.close();
if (answer !== dbName) {
  console.error("  Not confirmed. Nothing was run.");
  process.exit(1);
}

// The child loads the production file itself (loadEnv.js), so no
// MONGO_URI or EXPECTED_DB_NAME from this shell may come along.
const env = { ...process.env, HRMS_TARGET: "production", HRMS_PROD_CONFIRMED: dbName };
delete env.MONGO_URI;
delete env.EXPECTED_DB_NAME;

const child = spawn(resolved.file, resolved.args, { cwd: serverDir, stdio: "inherit", shell: false, env });
child.on("exit", (code, signal) => process.exit(signal ? 1 : code ?? 0));
