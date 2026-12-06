// Daily Company Profile expiry reminders (30, 15 and 7 days before a DSC,
// registration or document expires). Sends in-app notifications to users
// with organization.company.manage.
//
// Run once a day, e.g. as a Render Cron Job (see docs/COMPANY_PROFILE.md):
//   npm run reminders:expiry
// Safe to run more than once a day: reminders already sent are skipped.
//
// Options:
//   --dry-run   list what would be sent; writes nothing
import "../config/dns.js";
import "../config/loadEnv.js";
import mongoose from "mongoose";

import { connectDB } from "../config/db.js";
import { ensureNotificationIndexes } from "../modules/notifications/models/Notification.js";
import {
  collectExpiringItems,
  planReminders,
  runExpiryReminders,
} from "../modules/organization/services/companyExpiryReminders.js";
import { todayStr } from "../shared/utils/time.js";

const dryRun = process.argv.includes("--dry-run");

const main = async () => {
  if (!process.env.MONGO_URI) throw new Error("MONGO_URI is not configured.");
  await connectDB();

  const today = todayStr();

  if (dryRun) {
    // Ignores the ledger, so it shows every reminder due today or earlier
    // in the current window.
    const reminders = planReminders(await collectExpiringItems(today), new Map(), today);
    console.log(`[dry run] ${today}: ${reminders.length} reminder(s) would be considered.`);
    for (const reminder of reminders) console.log(`  - ${reminder.message} -> ${reminder.threshold}-day reminder`);
    return;
  }

  // Older databases still have a unique index that blocks a second
  // COMPANY_EXPIRY notification; replace it before sending.
  await ensureNotificationIndexes();

  const result = await runExpiryReminders({ today });
  console.log(
    `Expiry reminders ${today}: ${result.checked} item(s) expiring within 30 days, ${result.sent} reminder(s) sent, ${result.notifications ?? 0} notification(s) created.`
  );
};

try {
  await main();
} catch (error) {
  console.error("Expiry reminders failed:", error);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
