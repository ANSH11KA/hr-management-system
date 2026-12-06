// One-off: keep only the last 4 Aadhaar digits (run once per database):
//   npm run migrate:aadhaar [-- --dry-run]
//
// Employees saved before aadhaarLast4 existed hold the full number,
// encrypted, in personal.aadhaarNumber. For each: aadhaarLast4 is set
// from it (if not already set), and the full number is removed. The API
// already never returns it and clears it on the next save; this clears
// the rest. Prints counts only, never a number.
import "../config/dns.js";
import "../config/loadEnv.js";
import mongoose from "mongoose";

import { connectDB } from "../config/db.js";
import Employee from "../modules/employees/models/Employee.js";
import { storedAadhaarLast4 } from "../modules/employees/utils/employeeEncryption.js";

const dryRun = process.argv.includes("--dry-run");

const main = async () => {
  if (!process.env.MONGO_URI) throw new Error("MONGO_URI is not configured.");
  await connectDB();

  // Raw collection: the model's setter blanks aadhaarNumber on assignment.
  const cursor = Employee.collection.find(
    { "personal.aadhaarNumber": { $nin: ["", null] } },
    { projection: { "personal.aadhaarNumber": 1, "personal.aadhaarLast4": 1 } }
  );

  let found = 0;
  let derived = 0;
  let unreadable = 0;
  for await (const doc of cursor) {
    found += 1;
    const last4 = storedAadhaarLast4(doc.personal || {});
    if (!last4) unreadable += 1;
    else if (!doc.personal.aadhaarLast4) derived += 1;
    if (dryRun) continue;
    await Employee.collection.updateOne(
      { _id: doc._id },
      {
        $set: { "personal.aadhaarLast4": last4 || doc.personal.aadhaarLast4 || "" },
        $unset: { "personal.aadhaarNumber": "" },
      }
    );
  }

  const prefix = dryRun ? "[dry run] would clear" : "Cleared";
  console.log(`${prefix} the full Aadhaar number of ${found} employee(s); last 4 digits set for ${derived}.`);
  if (unreadable) console.log(`${unreadable} couldn't be decrypted or weren't 12 digits: their last 4 is left as it was.`);
};

main()
  .catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
