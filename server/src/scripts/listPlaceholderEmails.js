// Reads only. Lists active accounts whose email looks like a placeholder
// (e.g. @demo.com, @example.com, test@...), so each can be given a real,
// working email before Forgot password goes live: a reset code is sent
// only to the email already on the account.
//
//   node src/scripts/listPlaceholderEmails.js                              dev database (hrms_dev)
//   npm run prod -- src/scripts/listPlaceholderEmails.js                   production
//
// Writes nothing: no updates, no index builds, no collections created.
// Prints the email, name, role, whether it has an employee profile and why
// it looks like a placeholder, and
// for each the setUserEmail.js command to use (dry run first; nothing is
// run from here). Rules: modules/users/services/placeholderEmail.js.
import "../config/dns.js";
import "../config/loadEnv.js";
import mongoose from "mongoose";

import { runScript } from "../config/runScript.js";
import User from "../modules/users/models/User.js";
import Employee from "../modules/employees/models/Employee.js";
import { placeholderReason, setEmailCommand } from "../modules/users/services/placeholderEmail.js";

mongoose.set("autoIndex", false);
mongoose.set("autoCreate", false);

const list = async () => {
  const cursor = User.collection.find({ isActive: { $ne: false } }, { projection: { email: 1, name: 1, role: 1 } });
  const found = [];
  let checked = 0;
  for await (const user of cursor) {
    checked += 1;
    const reason = placeholderReason(user.email);
    if (reason) found.push({ _id: user._id, email: user.email || "(none)", name: user.name || "", role: user.role || "", reason });
  }
  // Which of them have an employee profile (one read, by user id).
  const withProfile = new Set((await Employee.collection.find({ user: { $in: found.map((row) => row._id) } }, { projection: { user: 1 } }).toArray()).map((e) => String(e.user)));
  console.log(`Read only. Active accounts checked: ${checked}. Email looks like a placeholder: ${found.length}`);
  for (const row of found.sort((a, b) => String(a.email).localeCompare(String(b.email)))) {
    console.log(`  ${row.email}  |  ${row.name}  |  ${row.role}  |  employee profile: ${withProfile.has(String(row._id)) ? "yes" : "no"}  |  ${row.reason}`);
    console.log(`      ${setEmailCommand(row.email)}`);
  }
  if (found.length) {
    console.log("Give each a real, working email before Forgot password goes live, with the command under it:");
    console.log("put the real address in place of <real-email>, run it with --dry-run first, then without. Nothing was run from here.");
  }
};

await runScript("listPlaceholderEmails", list);
