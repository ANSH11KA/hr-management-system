// Reads only. Lists active accounts whose email looks like a placeholder
// (e.g. @demo.com, @example.com, test@...), so each can be given a real,
// working email before Forgot password goes live: a reset code is sent
// only to the email already on the account.
//
//   node src/scripts/listPlaceholderEmails.js                              dev database (hrms_dev)
//   npm run prod -- src/scripts/listPlaceholderEmails.js                   production
//
// Writes nothing: no updates, no index builds, no collections created.
// Prints the email, name, role and why it looks like a placeholder; the
// rules are in modules/users/services/placeholderEmail.js.
import "../config/dns.js";
import "../config/loadEnv.js";
import mongoose from "mongoose";

import { runScript } from "../config/runScript.js";
import User from "../modules/users/models/User.js";
import { placeholderReason } from "../modules/users/services/placeholderEmail.js";

mongoose.set("autoIndex", false);
mongoose.set("autoCreate", false);

const list = async () => {
  const cursor = User.collection.find({ isActive: { $ne: false } }, { projection: { email: 1, name: 1, role: 1 } });
  const found = [];
  let checked = 0;
  for await (const user of cursor) {
    checked += 1;
    const reason = placeholderReason(user.email);
    if (reason) found.push({ email: user.email || "(none)", name: user.name || "", role: user.role || "", reason });
  }
  console.log(`Read only. Active accounts checked: ${checked}. Email looks like a placeholder: ${found.length}`);
  for (const row of found.sort((a, b) => String(a.email).localeCompare(String(b.email)))) {
    console.log(`  ${row.email}  |  ${row.name}  |  ${row.role}  |  ${row.reason}`);
  }
  if (found.length) console.log("Give each a real, working email (Employees page) before Forgot password goes live.");
};

await runScript("listPlaceholderEmails", list);
