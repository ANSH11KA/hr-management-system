// Dev only: set a Forgot password code you choose on one hrms_dev account,
// so the screens on the dev site can be tried end to end (on hrms_dev the
// emailed code is only logged, never readable). docs/PASSWORD_RESET.md.
//
//   cd server
//   node --env-file=.env.development.local scripts-dev/setDevResetCode.mjs <email>
//
// Asks for the 6-digit code twice at a hidden prompt (nothing is echoed).
// The code is never an argument, never printed, never logged. Stores only
// its hash (as the API does), valid 10 minutes, 0 wrong tries; any earlier
// code for that account stops working. Refuses any database not named
// exactly hrms_dev, before and after connecting.
import "../src/config/dns.js";
import mongoose from "mongoose";

import { dbNameFromUri } from "../src/config/dbGuard.js";
import { RESET_CODE_MINUTES } from "../src/modules/auth/services/accountChannel.js";
import { CODE_PATTERN, hashCode, normaliseEmail } from "../src/modules/auth/services/passwordService.js";

const DB = "hrms_dev";
const fail = (message) => {
  console.error(message);
  process.exit(1);
};

const args = process.argv.slice(2);
if (args.length !== 1 || args[0].startsWith("-")) fail("Usage: node --env-file=.env.development.local scripts-dev/setDevResetCode.mjs <email>\n(The code is asked for at a hidden prompt, never given as an argument.)");
const email = normaliseEmail(args[0]);
if (!email.includes("@")) fail("Give the account's email.");

const uriDb = dbNameFromUri(process.env.MONGO_URI || "");
if (uriDb !== DB || process.env.EXPECTED_DB_NAME !== DB) fail(`Refused: this tool runs only on ${DB} (the database here is "${uriDb || "unknown"}"). Nothing was changed.`);
if (process.env.NODE_ENV === "production" || process.env.HRMS_PROD_CONFIRMED) fail("Refused: not with production settings. Nothing was changed.");
if (!process.env.JWT_SECRET) fail("JWT_SECRET is not set (.env.development.local). Nothing was changed.");

// Hidden terminal input: raw mode, nothing echoed. Ctrl+C cancels.
const readHidden = (prompt) =>
  new Promise((resolve, reject) => {
    const { stdin, stdout } = process;
    if (!stdin.isTTY) {
      reject(new Error("A terminal is needed to type the code."));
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

mongoose.set("autoIndex", false);
mongoose.set("autoCreate", false);
console.log(`Database: ${uriDb} (expected ${DB})`);
let code = "";
try {
  await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 15000 });
  const db = mongoose.connection.db;
  if (db.databaseName !== DB) throw new Error(`Refused: connected to "${db.databaseName}", not ${DB}. Nothing was changed.`);
  const users = db.collection("users");
  const user = await users.findOne({ email }, { projection: { _id: 1, name: 1, isActive: 1 } });
  if (!user) throw new Error(`No account with the email ${email} on ${DB}. Nothing was changed.`);
  if (user.isActive === false) throw new Error(`${email} is deactivated: Forgot password won't accept a code for it. Nothing was changed.`);
  console.log(`Account: ${email}${user.name ? ` (${user.name})` : ""}`);

  code = (await readHidden("6-digit code (hidden): ")).trim();
  if (!CODE_PATTERN.test(code)) throw new Error("The code must be exactly 6 digits. Nothing was changed.");
  const again = (await readHidden("Type it again: ")).trim();
  if (again !== code) throw new Error("The two didn't match. Nothing was changed.");

  const expiresAt = new Date(Date.now() + RESET_CODE_MINUTES * 60000);
  await users.updateOne({ _id: user._id }, { $set: { resetCodeHash: hashCode(user._id, code), resetExpiresAt: expiresAt, resetAttempts: 0 } });
  console.log(`Code set for ${email}. It works once, until ${expiresAt.toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" })} IST, with 5 tries.`);
  console.log('Asking for a new code on the screen ("Send code" / "Send a new code") replaces it.');
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  code = "";
  await mongoose.disconnect().catch(() => {});
  console.log("Done. Disconnected.");
}
