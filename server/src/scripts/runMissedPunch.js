// Flags yesterday's (and older) attendance records that checked in but
// never checked out (Attendance.flags "missed_punch").
//
//   npm run jobs:missed-punch
//   npm run jobs:missed-punch -- --dry-run          count only; writes nothing
//   npm run jobs:missed-punch -- --since 2026-12-01 only records from that date
//
// Meant to run once a day after midnight IST (e.g. a Render Cron Job); not
// scheduled yet. Safe to run more than once: flagged records are skipped.
import "../config/dns.js";
import "../config/loadEnv.js";
import { runScript } from "../config/runScript.js";
import { runMissedPunchJob } from "../modules/attendance/services/missedPunchJob.js";
import { isValidDateStr } from "../shared/utils/time.js";

const dryRun = process.argv.includes("--dry-run");
const sinceIndex = process.argv.indexOf("--since");
const since = sinceIndex === -1 ? null : process.argv[sinceIndex + 1];

// Checked before connecting.
const argError =
  since !== null && !isValidDateStr(since) ? "--since needs a date as YYYY-MM-DD." : !process.env.MONGO_URI ? "MONGO_URI is not configured." : "";
if (argError) {
  console.error(argError);
  process.exit(1);
}

const main = async () => {
  const result = await runMissedPunchJob({ since, dryRun });
  console.log(
    dryRun
      ? `[dry run] ${result.today}: ${result.matching} record(s) would be flagged as missed punch.`
      : `Missed punch ${result.today}: ${result.flagged} record(s) flagged.`
  );
};

await runScript("Missed-punch job", main);
