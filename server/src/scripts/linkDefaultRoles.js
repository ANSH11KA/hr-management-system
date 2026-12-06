// Links users to the Role document of their role (User.role -> User.roles).
// Create employee does this for new users; accounts created before that
// was fixed have no link and rely on the legacy role defaults.
//
//   node src/scripts/linkDefaultRoles.js --dry-run   reads only: who would be linked
//   node src/scripts/linkDefaultRoles.js             links them
//   npm run prod -- src/scripts/linkDefaultRoles.js --dry-run   (production; asks for the database name)
//
// Idempotent: a second run links nobody. Touches only User.roles (adds the
// one Role id); nothing else on the user changes. Roles that don't exist
// yet are reported: run init:permissions first.
import "../config/dns.js";
import "../config/loadEnv.js";
import mongoose from "mongoose";

import { runScript } from "../config/runScript.js";
import { DEFAULT_ROLE_PERMISSIONS } from "../modules/users/permissionDefaults.js";
import { linkUsersToDefaultRoles } from "../modules/users/services/roleLinking.js";

const dryRun = process.argv.includes("--dry-run");
const unknown = process.argv.slice(2).filter((arg) => arg !== "--dry-run");
if (unknown.length) {
  console.error(`Unknown option: ${unknown.join(" ")}\nUsage: node src/scripts/linkDefaultRoles.js [--dry-run]`);
  process.exit(1);
}

// No index builds or collection creation from this script.
mongoose.set("autoIndex", false);
mongoose.set("autoCreate", false);

const main = async () => {
  const { roles, missingRoles } = await linkUsersToDefaultRoles({ codes: Object.keys(DEFAULT_ROLE_PERMISSIONS), dryRun });
  const tag = dryRun ? "[dry run] " : "";
  let total = 0;
  for (const { code, users, linked } of roles) {
    total += dryRun ? users.length : linked;
    console.log(`${tag}Role ${code}: ${users.length} user(s) not linked${dryRun ? "" : `; linked ${linked}`}.`);
    for (const user of users) console.log(`  ${user.email}`);
  }
  for (const code of missingRoles) console.log(`Role ${code} doesn't exist in this database yet: run init:permissions first. Its users were left as they are.`);
  console.log(dryRun ? `[dry run] ${total} user(s) would be linked. Nothing was written.` : `Linked ${total} user(s).`);
};

await runScript("linkDefaultRoles", main, { timeoutMs: 10 * 60 * 1000 });
