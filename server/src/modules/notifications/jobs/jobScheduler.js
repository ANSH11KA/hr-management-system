// The automatic daily check: the API runs the daily jobs itself, free, with
// no outside scheduler. A short while after start-up (Render's free plan
// starts the API on the first visit after a sleep), and then every hour
// while it is awake, it runs each daily job not yet done for the
// India-time day. A job that failed is tried again at the next check. The
// check runs in the background: it never holds up a request, and nothing
// it does can stop the API or the other jobs.
//
// JOBS_AUTORUN: "on" or "off". Unset: on with NODE_ENV=production, off
// otherwise, so development servers, the smoke runs and the tests never
// write on their own. Any other value stops the API at start-up.
import { JOBS, CHECK_EVERY_MINUTES, runJob } from "./jobRunner.js";
import { logger } from "../../../shared/utils/logger.js";

export const FIRST_CHECK_SECONDS = 20;

// -> { enabled, source } or { problem }
export const autorunSetting = (env = process.env) => {
  const raw = String(env.JOBS_AUTORUN ?? "").trim().toLowerCase();
  if (!raw) return { enabled: env.NODE_ENV === "production", source: "default" };
  if (raw === "on") return { enabled: true, source: "JOBS_AUTORUN" };
  if (raw === "off") return { enabled: false, source: "JOBS_AUTORUN" };
  return { problem: `JOBS_AUTORUN must be "on" or "off", not "${env.JOBS_AUTORUN}".` };
};

export const automaticJobs = () => Object.keys(JOBS).filter((key) => JOBS[key].automatic);

// Replaced by tests.
export const schedulerDeps = { runJob: (job, options) => runJob(job, options) };

export const schedulerState = { enabled: false, lastCheckAt: null, checking: false };

// One check: every automatic job in turn; each one's failure stays its own.
export const runDueJobs = async ({ now = new Date() } = {}) => {
  const out = [];
  for (const job of automaticJobs()) {
    try {
      out.push(await schedulerDeps.runJob(job, { trigger: "auto", now }));
    } catch (error) {
      // runJob records a job's own failure; this is the lock or the
      // database itself. Never the message (it may carry personal data).
      logger.error("Automatic job check failed", { job, reason: error?.name || "Error", ...(error?.code ? { code: error.code } : {}) });
      out.push({ job, status: "failed" });
    }
  }
  return out;
};

let timer = null;

export const stopDailyJobs = () => {
  if (timer) clearTimeout(timer);
  timer = null;
  schedulerState.enabled = false;
};

// Starts the hourly check when enabled. Returns whether it did.
export const startDailyJobs = ({ env = process.env, firstDelayMs = FIRST_CHECK_SECONDS * 1000, everyMs = CHECK_EVERY_MINUTES * 60 * 1000 } = {}) => {
  stopDailyJobs();
  const setting = autorunSetting(env);
  if (!setting.enabled) {
    logger.info("Daily jobs: automatic runs are off", { source: setting.source || "JOBS_AUTORUN" });
    return false;
  }
  schedulerState.enabled = true;
  const schedule = (ms) => {
    timer = setTimeout(check, ms);
    // Never keeps the process alive on its own.
    timer.unref?.();
  };
  const check = async () => {
    if (!schedulerState.checking) {
      schedulerState.checking = true;
      try {
        schedulerState.lastCheckAt = new Date();
        const results = await runDueJobs();
        const ran = results.filter((r) => r.status !== "skipped");
        if (ran.length) logger.info("Daily jobs checked", { ran: ran.map((r) => `${r.job}:${r.status}`).join(", ") });
      } catch (error) {
        logger.error("Automatic job check failed", { reason: error?.name || "Error" });
      } finally {
        schedulerState.checking = false;
      }
    }
    if (schedulerState.enabled) schedule(everyMs);
  };
  schedule(firstDelayMs);
  logger.info("Daily jobs: automatic runs are on", { jobs: automaticJobs().join(", "), firstCheckSeconds: Math.round(firstDelayMs / 1000), everyMinutes: Math.round(everyMs / 60000) });
  return true;
};
