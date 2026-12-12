// The daily jobs. The API runs them itself (jobScheduler.js: when it
// starts, then every hour, each job at most once a successful run per
// India-time day) and HR can run any of them now from the jobs page. Each
// is safe to run again: credits are given once per employee and month or
// per worked day, flagged days are skipped, each expiry reminder goes out
// once. Missed days are caught up, so the exact time doesn't matter.
//
// Results hold counts only (no names, no ids): they are stored on the run
// and shown on the page. `problem` marks a partial failure: the run counts
// as failed and the next hourly check tries again.
//
//   leave-credits     monthly earned leave (nothing until HR sets the leave
//                     policy start date) and comp-off for days worked on a
//                     weekly off or holiday
//   missed-punch      flags days with a check-in and no check-out
//   expiry-reminders  bells 30/15/7 days before DSC, registration and
//                     document expiry
import { runCompOffCreditJob, runMonthlyCreditJob } from "../../leave/services/leavePolicyService.js";
import { runMissedPunchJob } from "../../attendance/services/missedPunchJob.js";
import { runExpiryReminders } from "../../organization/services/companyExpiryReminders.js";
import { ensureNotificationIndexes } from "../models/Notification.js";

// Replaced by tests.
export const dailyDeps = {
  monthlyCredits: (args) => runMonthlyCreditJob(args),
  compOffCredits: (args) => runCompOffCreditJob(args),
  missedPunch: (args) => runMissedPunchJob(args),
  expiryReminders: (args) => runExpiryReminders(args),
  ensureIndexes: () => ensureNotificationIndexes(),
};

const count = (value) => (Array.isArray(value) ? value.length : Number(value) || 0);

const settle = (fn) => fn().then((value) => ({ status: "fulfilled", value }), (reason) => ({ status: "rejected", reason }));

// Both parts run, one after the other (they can touch the same balance),
// even if the first throws; either failure fails the run.
export const leaveCredits = async ({ today }) => {
  const el = await settle(() => dailyDeps.monthlyCredits({ today }));
  const compOff = await settle(() => dailyDeps.compOffCredits({ today }));
  const elOut = el.status === "fulfilled" ? el.value || {} : {};
  const coOut = compOff.status === "fulfilled" ? compOff.value || {} : {};
  const failed = count(elOut.failed) + count(coOut.failed);
  const problems = [];
  if (el.status === "rejected") problems.push(`Earned leave: ${el.reason?.message || "failed"}`);
  if (compOff.status === "rejected") problems.push(`Comp-off: ${compOff.reason?.message || "failed"}`);
  if (failed) problems.push(`${failed} credit(s) could not be saved`);
  return {
    elCredits: count(elOut.credits),
    elEmployees: count(elOut.employees),
    elSkipped: elOut.skipped || "",
    compOffCredits: count(coOut.credits),
    compOffDays: Number(coOut.days) || 0,
    failed,
    problem: problems.join(". "),
  };
};

export const missedPunch = async ({ today }) => {
  const out = await dailyDeps.missedPunch({ today });
  return { flagged: count(out?.flagged) };
};

// Older databases have a unique index that blocks a second expiry bell;
// replace it once per process before the first send.
let indexesReady = null;
export const resetIndexCheckForTests = () => {
  indexesReady = null;
};
export const expiryReminders = async ({ today }) => {
  if (!indexesReady) {
    indexesReady = dailyDeps.ensureIndexes().catch((error) => {
      indexesReady = null;
      throw error;
    });
  }
  await indexesReady;
  const out = await dailyDeps.expiryReminders({ today });
  return { checked: count(out?.checked), sent: count(out?.sent) };
};

export const DAILY_JOBS = Object.freeze({
  "leave-credits": {
    label: "Leave credits",
    description: "Earned leave each month and comp-off for days worked on a weekly off or holiday.",
    automatic: true,
    run: leaveCredits,
  },
  "missed-punch": {
    label: "Missed check-outs",
    description: "Flags past days with a check-in and no check-out.",
    automatic: true,
    run: missedPunch,
  },
  "expiry-reminders": {
    label: "Expiry reminders",
    description: "Reminders 30, 15 and 7 days before a DSC, registration or company document expires.",
    automatic: true,
    run: expiryReminders,
  },
});
