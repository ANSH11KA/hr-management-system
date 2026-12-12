// Set one user's password, typed by you in the terminal.
//
//   node src/scripts/resetPassword.js <email>                     dev database (hrms_dev), the default
//   node src/scripts/resetPassword.js --list-default
//   npm run prod -- src/scripts/resetPassword.js <email>          production
//   npm run prod -- src/scripts/resetPassword.js --list-default
//
// Production only through npm run prod (scripts-dev/prod.mjs asks you to
// type the database name). A MONGO_URI already in the environment is
// refused before connecting.
//
// <email>: asks for the new password twice (hidden: nothing is echoed),
//   checks it (at least 12 characters and the app's own rule), hashes it
//   as the app does (bcrypt, 10 rounds) and updates only that user. Any
//   unused invite link for them stops working. The password is never
//   printed or logged.
// --list-default: reads only. Lists the emails of users whose password is
//   still the old demo seed password (by comparing hashes).
import "../config/dns.js";
import "../config/loadEnv.js";
import { ENV_TARGET } from "../config/loadEnv.js";
import bcrypt from "bcryptjs";
import mongoose from "mongoose";

import { runScript } from "../config/runScript.js";
import User from "../modules/users/models/User.js";
import { OLD_SEED_PASSWORD, parseResetArgs, resetPasswordError, resetTargetError } from "../modules/users/services/passwordReset.js";

const fail = (message) => {
  console.error(message);
  process.exit(1);
};

// Hidden terminal input: raw mode, nothing echoed. Ctrl+C cancels.
const readHidden = (prompt) =>
  new Promise((resolve, reject) => {
    const { stdin, stdout } = process;
    if (!stdin.isTTY) {
      reject(new Error("A terminal is needed to type the password."));
      return;
    }
    stdout.write(prompt);
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding("utf8");
    let value = "";
    const done = (error) => {
      stdin.setRawMode(false);
      stdin.pause();
      stdin.removeListener("data", onData);
      stdout.write("\n");
      if (error) reject(error);
      else resolve(value);
    };
    const onData = (chunk) => {
      for (const char of chunk) {
        if (char === "\r" || char === "\n") return done();
        if (char === "\u0003") return done(new Error("Cancelled. Nothing was changed."));
        if (char === "\u007f" || char === "\b") value = value.slice(0, -1);
        else if (char >= " ") value += char;
      }
      return undefined;
    };
    stdin.on("data", onData);
  });

const args = parseResetArgs(process.argv.slice(2));
if (args.error) fail(`${args.error}\nUsage: node src/scripts/resetPassword.js <email> | --list-default   (production: npm run prod -- src/scripts/resetPassword.js ...)`);
const targetError = resetTargetError(ENV_TARGET);
if (targetError) fail(targetError);

// No index builds or collection creation from this script.
mongoose.set("autoIndex", false);
mongoose.set("autoCreate", false);

const listDefault = async () => {
  const users = User.collection.find({}, { projection: { email: 1, passwordHash: 1 } });
  const emails = [];
  let checked = 0;
  for await (const user of users) {
    checked += 1;
    if (user.passwordHash && (await bcrypt.compare(OLD_SEED_PASSWORD, user.passwordHash))) emails.push(user.email);
  }
  console.log(`Checked ${checked} users. Still on the old demo password: ${emails.length}`);
  for (const email of emails.sort()) console.log(`  ${email}`);
};

const reset = async (email) => {
  const user = await User.collection.findOne({ email }, { projection: { email: 1, name: 1, isActive: 1 } });
  if (!user) throw new Error(`No user with the email ${email}. Nothing was changed.`);
  console.log(`User: ${user.email}${user.name ? ` (${user.name})` : ""}${user.isActive === false ? " — inactive" : ""}`);

  const password = await readHidden("New password (hidden): ");
  const confirm = await readHidden("Type it again: ");
  const problem = resetPasswordError(password, confirm, user);
  if (problem) throw new Error(`${problem} Nothing was changed.`);

  const result = await User.collection.updateOne(
    { _id: user._id },
    {
      // passwordChangedAt: sign-in tokens issued before now stop working.
      $set: { passwordHash: await bcrypt.hash(password, 10), mustSetPassword: false, passwordChangedAt: new Date(), updatedAt: new Date() },
      $unset: { inviteTokenHash: 1, inviteExpiresAt: 1 },
    }
  );
  if (result.modifiedCount !== 1) throw new Error("The user wasn't updated.");
  console.log(`Password changed for ${user.email}.`);
};

// No overall time limit: it waits while you type the password.
await runScript("resetPassword", () => (args.mode === "list-default" ? listDefault() : reset(args.email)), { timeoutMs: null });
