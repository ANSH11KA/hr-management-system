// The first HR account of a fresh installation (no active HR account yet).
//
//   npm run prod -- src/scripts/createFirstHr.js <email> --name "First Last" [--employee-id ID --joining-date YYYY-MM-DD [--department HR] [--designation "HR Manager"]] --dry-run
//   npm run prod -- src/scripts/createFirstHr.js <email> --name "First Last" [...]
//   (node src/scripts/createFirstHr.js ... runs on the dev database, hrms_dev)
//
// Refuses when any active HR account exists, when the email looks like a
// placeholder or is taken, and when the roles and permissions aren't set up
// (run init:permissions first). The account gets a random password nobody
// knows; the HR person sets their own with "Forgot password?" (so SMTP must
// work first). --employee-id and --joining-date also create their employee
// profile, needed for their own attendance and leave.
// --dry-run reads only. Without it: asks you to type the database name,
// then creates the account (and profile) and writes an account audit entry.
// Rules: modules/users/services/accountAdmin.js (test/accountAdmin.test.js).
import "../config/dns.js";
import "../config/loadEnv.js";
import mongoose from "mongoose";
import readline from "node:readline/promises";

import { runScript } from "../config/runScript.js";
import { applyFirstHr, loadFirstHr, parseFirstHrArgs } from "../modules/users/services/accountAdmin.js";

const USAGE =
  'Usage: npm run prod -- src/scripts/createFirstHr.js <email> --name "First Last" [--employee-id ID --joining-date YYYY-MM-DD [--department HR] [--designation "HR Manager"]] [--dry-run]';

const args = parseFirstHrArgs(process.argv.slice(2));
if (args.error) {
  console.error(`${args.error}\n${USAGE}`);
  process.exit(1);
}

mongoose.set("autoIndex", false);
mongoose.set("autoCreate", false);

const main = async () => {
  const database = mongoose.connection.db.databaseName;
  const plan = await loadFirstHr(args);
  if (plan.error) throw new Error(plan.error);
  const tag = args.dryRun ? "[dry run] " : "";
  console.log(`${tag}Database: ${database}`);
  for (const line of plan.lines) console.log(`${tag}${line}`);
  if (args.dryRun) {
    console.log("[dry run] Nothing was changed. Run again without --dry-run to create it.");
    return;
  }
  if (!process.stdin.isTTY) throw new Error("A terminal is needed to confirm. Nothing was changed.");
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const answer = (await rl.question(`Type the database name (${database}) to create it: `)).trim();
  rl.close();
  if (answer !== database) throw new Error("Not confirmed. Nothing was changed.");
  for (const line of await applyFirstHr(plan, args, { database })) console.log(line);
};

await runScript("createFirstHr", main, { timeoutMs: null });
