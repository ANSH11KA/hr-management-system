// Change one account's sign-in email (any role), e.g. to replace a
// placeholder such as hr@demo.com with the person's real address.
//
//   npm run prod -- src/scripts/setUserEmail.js <current-email> <new-email> --dry-run
//   npm run prod -- src/scripts/setUserEmail.js <current-email> <new-email>
//   (node src/scripts/setUserEmail.js ... runs on the dev database, hrms_dev)
//
// --dry-run reads only and shows what would happen: the account, both
// emails, the employee profile's personal email, sessions, an unused invite
// link, a pending reset code and the notice to the old address.
// Without it: the same, then asks you to type the database name and the new
// email again. Only then it changes the email, ends every session of that
// account, cancels an unused invite link and reset code, changes the
// profile's personal email only if it equals the old sign-in email, sends a
// short notice to the old address when email is set up here and the old
// address isn't a placeholder, and writes an account audit entry.
// Emails are trimmed and compared without case, as sign-in does. No
// password or code is ever set, shown or stored.
// Rules: modules/users/services/accountAdmin.js (test/accountAdmin.test.js).
import "../config/dns.js";
import "../config/loadEnv.js";
import mongoose from "mongoose";
import readline from "node:readline/promises";

import { runScript } from "../config/runScript.js";
import { applyEmailChange, loadEmailChange, normaliseEmail } from "../modules/users/services/accountAdmin.js";

const USAGE = "Usage: npm run prod -- src/scripts/setUserEmail.js <current-email> <new-email> [--dry-run]";
const argv = process.argv.slice(2);
const dryRun = argv.includes("--dry-run");
const positional = argv.filter((a) => a !== "--dry-run");
if (positional.length !== 2 || positional.some((a) => a.startsWith("-"))) {
  console.error(USAGE);
  process.exit(1);
}
const [currentEmail, newEmail] = positional;

mongoose.set("autoIndex", false);
mongoose.set("autoCreate", false);

const ask = async (question) => {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    return (await rl.question(question)).trim();
  } finally {
    rl.close();
  }
};

const main = async () => {
  const database = mongoose.connection.db.databaseName;
  const plan = await loadEmailChange({ currentEmail, newEmail });
  if (plan.error) throw new Error(plan.error);
  console.log(`${dryRun ? "[dry run] " : ""}Database: ${database}`);
  for (const line of plan.lines) console.log(`${dryRun ? "[dry run] " : ""}${line}`);
  if (dryRun) {
    console.log("[dry run] Nothing was changed. Run again without --dry-run to apply.");
    return;
  }
  if (!process.stdin.isTTY) throw new Error("A terminal is needed to confirm. Nothing was changed.");
  if ((await ask(`Type the database name (${database}) to apply: `)) !== database) throw new Error("Not confirmed. Nothing was changed.");
  if (normaliseEmail(await ask("Type the new email again: ")) !== plan.newEmail) throw new Error("The new email didn't match. Nothing was changed.");
  for (const line of await applyEmailChange(plan, { database })) console.log(line);
};

await runScript("setUserEmail", main, { timeoutMs: null });
