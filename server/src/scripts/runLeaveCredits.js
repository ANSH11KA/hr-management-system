// Leave credit jobs (docs/LEAVE_POLICY.md):
//   monthly EL  +1 EL per month for active / probation employees, from
//               max(policy start date, joining month); a joiner on or
//               before the 15th gets the joining month. Catches up missed
//               months. Does nothing until HR sets the policy start date.
//   comp-off    +0.5 / +1 CL for days worked on a weekly off or holiday,
//               once the day is final (looks back 60 days by default)
//
//   npm run jobs:leave-credits
//   npm run jobs:leave-credits -- --dry-run          count only; writes nothing
//   npm run jobs:leave-credits -- --only el|comp-off
//   npm run jobs:leave-credits -- --since 2026-10-01 comp-off: days from that date
//
// Meant to run once a day after midnight IST (e.g. a Render Cron Job); not
// scheduled yet. Safe to run more than once: credits are idempotent per
// employee + month and per attendance day.
import "../config/dns.js";
import "../config/loadEnv.js";
import { runScript } from "../config/runScript.js";
import { runCompOffCreditJob, runMonthlyCreditJob } from "../modules/leave/services/leavePolicyService.js";
import { isValidDateStr } from "../shared/utils/time.js";

const argValue = (name) => {
  const index = process.argv.indexOf(name);
  return index === -1 ? null : process.argv[index + 1];
};

const dryRun = process.argv.includes("--dry-run");
const only = argValue("--only");
const since = argValue("--since");

// Checked before connecting.
const argError =
  only !== null && !["el", "comp-off"].includes(only)
    ? "--only must be el or comp-off."
    : since !== null && !isValidDateStr(since)
      ? "--since needs a date as YYYY-MM-DD."
      : !process.env.MONGO_URI
        ? "MONGO_URI is not configured."
        : "";
if (argError) {
  console.error(argError);
  process.exit(1);
}

const main = async () => {
  if (only !== "comp-off") {
    const el = await runMonthlyCreditJob({ dryRun });
    console.log(el.skipped ? `Monthly EL: skipped. ${el.skipped}` : `Monthly EL${dryRun ? " [dry run]" : ""}: ${el.credits} credit(s) for ${el.employees} employee(s).`);
    if (el.failed?.length) process.exitCode = 1;
  }
  if (only !== "el") {
    const cl = await runCompOffCreditJob({ since, dryRun });
    console.log(cl.skipped ? `Comp-off: skipped. ${cl.skipped}` : `Comp-off${dryRun ? " [dry run]" : ""} since ${cl.since}: ${cl.credits} credit(s), ${cl.days} day(s).`);
    if (cl.lowered?.length) console.log(`Comp-off: ${cl.lowered.length} day(s) now worth less than credited; not debited. HR notified about ${cl.notified ?? 0} new one(s).`);
    if (cl.failed?.length) process.exitCode = 1;
  }
};

await runScript("Leave credit jobs", main);
