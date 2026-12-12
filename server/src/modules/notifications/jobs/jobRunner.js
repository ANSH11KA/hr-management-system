// Runs a job, by hand ("Run now", POST /notifications/jobs/:job/run) or
// from the automatic daily check (jobScheduler.js), and records each run
// (JobRun). A JobLock per job and India-time day makes sure:
//   - one run of a job at a time, on any number of API copies;
//   - the automatic check runs a daily job once a day after it succeeded,
//     and again at the next hourly check after it failed;
//   - "Run now" always runs (again) unless that job is running right now.
// A failing job never throws out of runJob: the run is marked failed, the
// log gets the job and the kind of error (never the message, which may
// carry personal data), and the page shows the message to HR.
import JobRun from "../models/JobRun.js";
import JobLock from "../models/JobLock.js";
import { JOBS as REMINDER_JOBS } from "./reminderJobs.js";
import { DAILY_JOBS } from "./dailyJobs.js";
import { getPolicySetting } from "../../leave/services/leavePolicyService.js";
import { logger, redactText } from "../../../shared/utils/logger.js";
import { todayStr } from "../../../shared/utils/time.js";

export const JOBS = Object.freeze({ ...DAILY_JOBS, ...REMINDER_JOBS });
// A run that holds its lock longer than this is taken to have died with
// its server; the lock frees itself.
export const LOCK_MINUTES = 30;
export const CHECK_EVERY_MINUTES = 60;

const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const minutes = (n) => n * 60 * 1000;
const timeIST = (date) => new Date(date).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" });

// Replaced by tests.
export const runnerDeps = { policySetting: () => getPolicySetting() };

// --------------------------------------------------
// The lock
// --------------------------------------------------

// Which existing lock a trigger may take over: the automatic check only a
// failed day (a done day is finished), "Run now" a done or failed one;
// either a running one whose time is up.
export const claimFilter = (job, day, trigger, now) => ({
  job,
  day,
  $or: [{ state: trigger === "auto" ? "failed" : { $in: ["done", "failed"] } }, { state: "running", expiresAt: { $lte: now } }],
});

let lockIndexReady = null;
const ensureLockIndex = () => {
  if (!lockIndexReady) {
    lockIndexReady = JobLock.init().catch((error) => {
      lockIndexReady = null;
      throw error;
    });
  }
  return lockIndexReady;
};

// -> { claimed: true, lock } or { claimed: false, state, lockedAt }
export const claimLock = async (job, day, trigger, now) => {
  await ensureLockIndex();
  try {
    const lock = await JobLock.findOneAndUpdate(
      claimFilter(job, day, trigger, now),
      { $set: { state: "running", trigger, lockedAt: now, expiresAt: new Date(now.getTime() + minutes(LOCK_MINUTES)), finishedAt: null } },
      { upsert: true, new: true, lean: true }
    );
    return { claimed: true, lock };
  } catch (error) {
    // The day's lock exists and may not be taken (or another copy just
    // inserted it).
    if (error?.code !== 11000) throw error;
    const held = await JobLock.findOne({ job, day }).lean();
    return { claimed: false, state: held?.state || "running", lockedAt: held?.lockedAt || null };
  }
};

const releaseLock = (lock, state) =>
  JobLock.updateOne({ _id: lock._id, state: "running", lockedAt: lock.lockedAt }, { $set: { state, finishedAt: new Date(), expiresAt: null } });

// --------------------------------------------------
// Running
// --------------------------------------------------

const logFailure = (job, day, trigger, runId, error) =>
  logger.error("Job failed", { job, day, trigger, runId: runId ? String(runId) : null, reason: error?.name || "Error", ...(error?.code ? { code: error.code } : {}) });

// One line for HR, from a run's result.
export const describeResult = (job, result) => {
  const r = result || {};
  if (job === "leave-credits") {
    const el = r.elSkipped ? "earned leave: not credited (no leave policy start date)" : `${r.elCredits ?? 0} earned-leave credit(s)`;
    return `${el}, ${r.compOffCredits ?? 0} comp-off credit(s)${r.failed ? `, ${r.failed} failed` : ""}`;
  }
  if (job === "missed-punch") return `${r.flagged ?? 0} day(s) flagged as a missed check-out`;
  if (job === "expiry-reminders") return `${r.sent ?? 0} reminder(s) sent for ${r.checked ?? 0} expiring item(s)`;
  return `${r.sent ?? 0} reminder(s) sent`;
};

// -> { job, status: "done" | "failed" | "skipped", runId?, result?, error?, summary? }
// trigger "auto": skipped when the day is done or the job is running.
// trigger "manual": 409 when the job is running now.
export const runJob = async (job, { by = null, trigger = "manual", now = new Date() } = {}) => {
  const entry = JOBS[job];
  if (!entry) throw fail(404, `Unknown job. Jobs: ${Object.keys(JOBS).join(", ")}.`);
  if (trigger === "auto" && !entry.automatic) throw fail(400, "This job only runs by hand.");
  const day = todayStr(now);
  const claim = await claimLock(job, day, trigger, now);
  if (!claim.claimed) {
    if (trigger === "manual") {
      throw fail(409, `${entry.label} is running now${claim.lockedAt ? ` (started ${timeIST(claim.lockedAt)})` : ""}. Try again in a minute.`);
    }
    return { job, status: "skipped", reason: claim.state };
  }

  let run = null;
  try {
    run = await JobRun.create({ job, day, trigger, startedAt: new Date(), by });
    const { problem = "", ...result } = (await entry.run({ now, today: day })) || {};
    const status = problem ? "failed" : "done";
    const error = problem ? redactText(problem).slice(0, 300) : "";
    await JobRun.updateOne({ _id: run._id }, { $set: { status, finishedAt: new Date(), result, error } });
    await releaseLock(claim.lock, status);
    if (problem) logFailure(job, day, trigger, run._id, { name: "PartialFailure" });
    return { job, status, runId: run._id, result, error, summary: describeResult(job, result) };
  } catch (error) {
    const message = redactText(String(error?.message || error)).slice(0, 300);
    logFailure(job, day, trigger, run?._id, error);
    // Recording the failure must not fail in turn.
    if (run) await JobRun.updateOne({ _id: run._id }, { $set: { status: "failed", finishedAt: new Date(), error: message } }).catch(() => {});
    await releaseLock(claim.lock, "failed").catch(() => {});
    return { job, status: "failed", runId: run?._id || null, error: message };
  }
};

// --------------------------------------------------
// The page
// --------------------------------------------------

const runView = (run, now) => ({
  _id: run._id,
  startedAt: run.startedAt,
  finishedAt: run.finishedAt,
  trigger: run.trigger || "manual",
  by: run.by?.name || null,
  // Still "running" long after the lock ran out: its server stopped.
  status: run.status === "running" && now - new Date(run.startedAt) > minutes(LOCK_MINUTES) ? "interrupted" : run.status,
  summary: run.status === "done" || run.result ? describeResult(run.job, run.result) : "",
  error: run.error || "",
});

export const LEAVE_START_NOTICE = Object.freeze({
  kind: "waiting",
  text: "Earned leave isn't being credited: no leave policy start date is set, so no earned-leave balance grows. Set it on the Leave policy page. Comp-off for days worked on a weekly off or holiday is still credited.",
  link: "/leave-policy",
  linkText: "Open Leave policy",
});

// automatic: whether this server runs the daily jobs itself.
export const listJobs = async ({ now = new Date(), automatic = false, lastCheckAt = null } = {}) => {
  const day = todayStr(now);
  const [runs, locks, policy] = await Promise.all([
    JobRun.find({ job: { $in: Object.keys(JOBS) } }).sort({ startedAt: -1 }).limit(300).populate("by", "name").lean(),
    JobLock.find({ day }).lean(),
    runnerDeps.policySetting(),
  ]);
  const jobs = Object.entries(JOBS).map(([key, entry]) => {
    const mine = runs.filter((r) => r.job === key);
    const lastDone = mine.find((r) => r.status === "done");
    return {
      key,
      label: entry.label,
      description: entry.description || "",
      automatic: Boolean(entry.automatic),
      today: locks.find((l) => l.job === key)?.state || "not-run",
      lastSuccessAt: lastDone?.finishedAt || null,
      lastRuns: mine.slice(0, 5).map((r) => runView(r, now)),
      notice: key === "leave-credits" && !policy?.policyStartDate ? LEAVE_START_NOTICE : null,
    };
  });
  return { day, automatic, checkEveryMinutes: CHECK_EVERY_MINUTES, lastCheckAt, jobs };
};
