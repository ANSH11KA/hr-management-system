// Deactivate or reactivate one account (any role, with or without an
// employee profile), e.g. the old placeholder HR account after handover.
//
//   npm run prod -- src/scripts/setUserActive.js <email> --deactivate --dry-run
//   npm run prod -- src/scripts/setUserActive.js <email> --deactivate
//   npm run prod -- src/scripts/setUserActive.js <email> --activate [--dry-run]
//   (node src/scripts/setUserActive.js ... runs on the dev database, hrms_dev)
//
// --deactivate: the account can't sign in and every session ends at once.
// Refused when it would leave no active account able to manage roles. An
// employee profile's status becomes inactive too, as Deactivate on the
// Employees page does.
// --activate: the account can sign in again. The employee profile is left
// as it is (HR's Rejoin brings an exited employee back).
// --dry-run reads only and says all this for the account. Without it: asks
// you to type the database name, then changes it and writes an account
// audit entry. Emails are trimmed and compared without case, as sign-in
// does. No password is set, shown or stored.
// Rules: modules/users/services/accountAdmin.js (test/accountAdmin.test.js).
import "../config/dns.js";
import "../config/loadEnv.js";
import mongoose from "mongoose";
import readline from "node:readline/promises";

import { runScript } from "../config/runScript.js";
import { applyActiveChange, loadActiveChange, parseActiveArgs } from "../modules/users/services/accountAdmin.js";

const USAGE = "Usage: npm run prod -- src/scripts/setUserActive.js <email> --deactivate | --activate [--dry-run]";
const args = parseActiveArgs(process.argv.slice(2));
if (args.error) {
  console.error(`${args.error}\n${USAGE}`);
  process.exit(1);
}

mongoose.set("autoIndex", false);
mongoose.set("autoCreate", false);

const main = async () => {
  const database = mongoose.connection.db.databaseName;
  const plan = await loadActiveChange(args);
  if (plan.error) throw new Error(plan.error);
  const tag = args.dryRun ? "[dry run] " : "";
  console.log(`${tag}Database: ${database}`);
  for (const line of plan.lines) console.log(`${tag}${line}`);
  if (args.dryRun) {
    console.log("[dry run] Nothing was changed. Run again without --dry-run to apply.");
    return;
  }
  if (!process.stdin.isTTY) throw new Error("A terminal is needed to confirm. Nothing was changed.");
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const answer = (await rl.question(`Type the database name (${database}) to apply: `)).trim();
  rl.close();
  if (answer !== database) throw new Error("Not confirmed. Nothing was changed.");
  for (const line of await applyActiveChange(plan, { database })) console.log(line);
};

await runScript("setUserActive", main, { timeoutMs: null });
