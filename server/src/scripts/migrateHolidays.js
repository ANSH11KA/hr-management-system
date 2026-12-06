// One-off migration for holidays scoped by company (run once per database):
//   npm run migrate:holidays [-- --dry-run]
//
// 1. Drops the old unique index on `date` alone (unique_holiday_date), which
//    would stop two companies, or two states, having a holiday on the same
//    date. The new index (company + date + name) is built by Mongoose.
// 2. Holidays without a company: if the database has exactly one company,
//    assigns them to it. Otherwise lists them; they keep applying to
//    everyone until HR edits each one and picks a company.
import "../config/dns.js";
import "../config/loadEnv.js";
import mongoose from "mongoose";

import { connectDB } from "../config/db.js";
import Holiday from "../modules/attendance/models/Holiday.js";
import Company from "../modules/organization/models/Company.js";

const dryRun = process.argv.includes("--dry-run");
const OLD_INDEX = "unique_holiday_date";

const main = async () => {
  if (!process.env.MONGO_URI) throw new Error("MONGO_URI is not configured.");
  await connectDB();

  const indexes = await Holiday.collection.indexes().catch(() => []);
  if (indexes.some((index) => index.name === OLD_INDEX)) {
    if (dryRun) console.log(`[dry run] would drop index ${OLD_INDEX}`);
    else {
      await Holiday.collection.dropIndex(OLD_INDEX);
      console.log(`Dropped index ${OLD_INDEX}.`);
    }
  } else {
    console.log(`Index ${OLD_INDEX} not present.`);
  }

  if (!dryRun) await Holiday.syncIndexes();

  const unscoped = await Holiday.find({ $or: [{ company: null }, { company: { $exists: false } }] })
    .select("name date")
    .lean();
  if (!unscoped.length) {
    console.log("Every holiday has a company.");
    return;
  }

  const companies = await Company.find().select("name").limit(2).lean();
  if (companies.length === 1) {
    if (dryRun) {
      console.log(`[dry run] would assign ${unscoped.length} holiday(s) to ${companies[0].name}.`);
    } else {
      const result = await Holiday.updateMany(
        { _id: { $in: unscoped.map((holiday) => holiday._id) } },
        { $set: { company: companies[0]._id } }
      );
      console.log(`Assigned ${result.modifiedCount} holiday(s) to ${companies[0].name}.`);
    }
    return;
  }

  console.log(
    `${unscoped.length} holiday(s) have no company and there ${companies.length ? "are several companies" : "is no company"}; ` +
      "edit them in Holidays and pick a company. Until then they apply to everyone:"
  );
  for (const holiday of unscoped) console.log(`  - ${holiday.date} ${holiday.name}`);
};

try {
  await main();
} catch (error) {
  console.error("Holiday migration failed:", error);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
