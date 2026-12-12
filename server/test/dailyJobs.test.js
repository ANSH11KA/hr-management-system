// The daily jobs, the job runner (lock per job and India-time day) and the
// automatic hourly check. No database: the models are mocked. The real lock
// on MongoDB is exercised by the local smoke run.
import { afterEach, describe, mock, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import mongoose from "mongoose";

import JobRun from "../src/modules/notifications/models/JobRun.js";
import JobLock from "../src/modules/notifications/models/JobLock.js";
import { logger } from "../src/shared/utils/logger.js";
import * as daily from "../src/modules/notifications/jobs/dailyJobs.js";
import * as runner from "../src/modules/notifications/jobs/jobRunner.js";
import * as scheduler from "../src/modules/notifications/jobs/jobScheduler.js";

const oid = () => new mongoose.Types.ObjectId();
const chain = (value) => {
  const q = {};
  for (const m of ["select", "populate", "sort", "limit", "lean"]) q[m] = () => q;
  q.then = (resolve, reject) => Promise.resolve(value).then(resolve, reject);
  return q;
};
const NOW = new Date("2026-12-12T04:30:00Z"); // 10:00 IST
const duplicate = () => Object.assign(new Error("E11000 duplicate key"), { code: 11000 });

// The models as the runner uses them; returns what was written.
const fakeStore = ({ lockState = null } = {}) => {
  const seen = { claims: [], runs: [], runUpdates: [], lockUpdates: [] };
  mock.method(JobLock, "init", async () => {});
  mock.method(JobLock, "findOneAndUpdate", async (filter, update) => {
    seen.claims.push({ filter, update });
    if (lockState) throw duplicate();
    return { _id: oid(), job: filter.job, day: filter.day, ...update.$set };
  });
  mock.method(JobLock, "findOne", () => chain(lockState ? { state: lockState, lockedAt: new Date("2026-12-12T04:25:00Z") } : null));
  mock.method(JobLock, "updateOne", (filter, update) => {
    seen.lockUpdates.push({ filter, set: update.$set });
    return Object.assign(Promise.resolve({}), { catch: (fn) => Promise.resolve({}).catch(fn) });
  });
  mock.method(JobRun, "create", async (doc) => {
    seen.runs.push(doc);
    return { _id: oid(), ...doc };
  });
  mock.method(JobRun, "updateOne", (filter, update) => {
    seen.runUpdates.push(update.$set);
    return Object.assign(Promise.resolve({}), { catch: (fn) => Promise.resolve({}).catch(fn) });
  });
  return seen;
};

afterEach(() => {
  mock.restoreAll();
  scheduler.stopDailyJobs();
  daily.resetIndexCheckForTests();
});

describe("JOBS_AUTORUN", () => {
  test("unset: on in production only; on/off as set; anything else is refused", () => {
    assert.deepEqual(scheduler.autorunSetting({ NODE_ENV: "production" }), { enabled: true, source: "default" });
    assert.deepEqual(scheduler.autorunSetting({ NODE_ENV: "development" }), { enabled: false, source: "default" });
    assert.deepEqual(scheduler.autorunSetting({}), { enabled: false, source: "default" });
    assert.equal(scheduler.autorunSetting({ NODE_ENV: "development", JOBS_AUTORUN: "on" }).enabled, true);
    assert.equal(scheduler.autorunSetting({ NODE_ENV: "production", JOBS_AUTORUN: " OFF " }).enabled, false);
    assert.match(scheduler.autorunSetting({ JOBS_AUTORUN: "yes" }).problem, /must be "on" or "off"/);
  });

  test("the API refuses a bad value at start-up and starts the check after it listens", () => {
    const app = fs.readFileSync(new URL("../src/app.js", import.meta.url), "utf8");
    assert.match(app, /autorun\.problem[\s\S]*process\.exit\(1\)/);
    assert.match(app, /app\.listen\(port, listenCallback\(port\)\);\s*\/\/[^\n]*\n[^\n]*\n\s*startDailyJobs\(\);/);
  });

  test("off: nothing is scheduled; on: one timer that never keeps the process alive", () => {
    const timeouts = mock.method(globalThis, "setTimeout", () => ({ unref() {} }));
    assert.equal(scheduler.startDailyJobs({ env: { NODE_ENV: "development" } }), false);
    assert.equal(timeouts.mock.callCount(), 0);
    assert.equal(scheduler.schedulerState.enabled, false);

    let unrefd = false;
    timeouts.mock.mockImplementation(() => ({ unref: () => (unrefd = true) }));
    assert.equal(scheduler.startDailyJobs({ env: { NODE_ENV: "production" }, firstDelayMs: 5, everyMs: 10 }), true);
    assert.equal(timeouts.mock.callCount(), 1);
    assert.equal(timeouts.mock.calls[0].arguments[1], 5);
    assert.ok(unrefd);
    assert.equal(scheduler.schedulerState.enabled, true);
  });

  test("the daily jobs are automatic; the reminder jobs are not", () => {
    assert.deepEqual(scheduler.automaticJobs(), ["leave-credits", "missed-punch", "expiry-reminders"]);
    assert.ok(!runner.JOBS["dar-reminders"].automatic);
  });
});

describe("the lock", () => {
  test("the automatic check takes over only a failed day; Run now also a done one; either a running one past its time", () => {
    const auto = runner.claimFilter("leave-credits", "2026-12-12", "auto", NOW);
    assert.deepEqual(auto, { job: "leave-credits", day: "2026-12-12", $or: [{ state: "failed" }, { state: "running", expiresAt: { $lte: NOW } }] });
    const manual = runner.claimFilter("leave-credits", "2026-12-12", "manual", NOW);
    assert.deepEqual(manual.$or[0], { state: { $in: ["done", "failed"] } });
  });

  test("a run takes the day's lock (India time), runs, and marks the day done", async () => {
    const seen = fakeStore();
    mock.method(runner.JOBS["missed-punch"], "run", async ({ today }) => ({ flagged: 3, today }));
    const lateEvening = new Date("2026-12-12T19:00:00Z"); // 00:30 IST on the 13th
    const out = await runner.runJob("missed-punch", { trigger: "auto", now: lateEvening });
    assert.equal(out.status, "done");
    assert.equal(seen.claims[0].filter.day, "2026-12-13");
    assert.equal(seen.claims[0].update.$set.state, "running");
    assert.equal(seen.claims[0].update.$set.expiresAt.getTime() - lateEvening.getTime(), runner.LOCK_MINUTES * 60000);
    assert.deepEqual([seen.runs[0].trigger, seen.runs[0].day, seen.runs[0].by], ["auto", "2026-12-13", null]);
    assert.equal(seen.runUpdates[0].status, "done");
    assert.equal(seen.lockUpdates[0].set.state, "done");
    assert.equal(seen.lockUpdates[0].filter.state, "running", "releases only its own running lock");
    assert.equal(out.summary, "3 day(s) flagged as a missed check-out");
  });

  test("the automatic check skips a done or running day; Run now on a running job is a 409", async () => {
    fakeStore({ lockState: "done" });
    const job = mock.method(runner.JOBS["missed-punch"], "run", async () => ({ flagged: 1 }));
    assert.deepEqual(await runner.runJob("missed-punch", { trigger: "auto", now: NOW }), { job: "missed-punch", status: "skipped", reason: "done" });
    assert.equal(job.mock.callCount(), 0);

    mock.restoreAll();
    fakeStore({ lockState: "running" });
    await assert.rejects(runner.runJob("missed-punch", { trigger: "manual", by: oid(), now: NOW }), (e) => e.statusCode === 409 && /running now \(started 09:55/.test(e.message));
  });

  test("unknown jobs are refused; reminder jobs never run automatically", async () => {
    fakeStore();
    await assert.rejects(runner.runJob("nope"), (e) => e.statusCode === 404);
    await assert.rejects(runner.runJob("dar-reminders", { trigger: "auto" }), (e) => e.statusCode === 400);
  });
});

describe("failures", () => {
  test("a job that throws: the run and the day are marked failed, nothing is thrown, the log has no message", async () => {
    const seen = fakeStore();
    const logged = [];
    mock.method(logger, "error", (msg, fields) => logged.push({ msg, fields }));
    mock.method(runner.JOBS["expiry-reminders"], "run", async () => {
      throw new Error("Cast to ObjectId failed for value \"Asha Rao\"");
    });
    const out = await runner.runJob("expiry-reminders", { trigger: "auto", now: NOW });
    assert.equal(out.status, "failed");
    assert.match(out.error, /Cast to ObjectId failed/, "HR sees the message on the page");
    assert.equal(seen.runUpdates[0].status, "failed");
    assert.equal(seen.lockUpdates[0].set.state, "failed", "the next hourly check tries again");
    assert.equal(logged.length, 1);
    assert.equal(logged[0].msg, "Job failed");
    assert.deepEqual(Object.keys(logged[0].fields).sort(), ["day", "job", "reason", "runId", "trigger"]);
    assert.doesNotMatch(JSON.stringify(logged), /Asha|Cast to/);
  });

  test("a partial failure (some credits not saved) fails the run, keeps the counts", async () => {
    const seen = fakeStore();
    mock.method(logger, "error", () => {});
    mock.method(runner.JOBS["leave-credits"], "run", async () => ({ elCredits: 4, compOffCredits: 1, failed: 2, problem: "2 credit(s) could not be saved" }));
    const out = await runner.runJob("leave-credits", { trigger: "manual", by: oid(), now: NOW });
    assert.equal(out.status, "failed");
    assert.equal(seen.runUpdates[0].result.elCredits, 4);
    assert.equal(seen.runUpdates[0].error, "2 credit(s) could not be saved");
    assert.equal(seen.lockUpdates[0].set.state, "failed");
  });

  test("one job's failure (even of the lock itself) never stops the others", async () => {
    mock.method(logger, "error", () => {});
    const ran = [];
    mock.method(scheduler.schedulerDeps, "runJob", async (job, options) => {
      ran.push([job, options.trigger]);
      if (job === "leave-credits") throw new Error("database unreachable");
      return { job, status: "done" };
    });
    const out = await scheduler.runDueJobs({ now: NOW });
    assert.deepEqual(ran, [["leave-credits", "auto"], ["missed-punch", "auto"], ["expiry-reminders", "auto"]]);
    assert.deepEqual(out.map((r) => r.status), ["failed", "done", "done"]);
  });
});

describe("the daily jobs", () => {
  test("leave credits: counts only; earned leave waits for the policy start date, comp-off still runs", async () => {
    mock.method(daily.dailyDeps, "monthlyCredits", async () => ({ skipped: "No policy start date set. HR sets it with the backfill.", credits: 0 }));
    mock.method(daily.dailyDeps, "compOffCredits", async () => ({ credits: 2, days: 1.5, lowered: [{ employee: oid() }], failed: [] }));
    const out = await daily.leaveCredits({ today: "2026-12-12" });
    assert.deepEqual(out, { elCredits: 0, elEmployees: 0, elSkipped: "No policy start date set. HR sets it with the backfill.", compOffCredits: 2, compOffDays: 1.5, failed: 0, problem: "" });
    assert.equal(runner.describeResult("leave-credits", out), "earned leave: not credited (no leave policy start date), 2 comp-off credit(s)");
  });

  test("leave credits: if earned leave throws, comp-off still runs and the run fails", async () => {
    const order = [];
    mock.method(daily.dailyDeps, "monthlyCredits", async () => {
      order.push("el");
      throw new Error("write conflict");
    });
    mock.method(daily.dailyDeps, "compOffCredits", async () => {
      order.push("comp-off");
      return { credits: 1, days: 1, failed: [String(oid())] };
    });
    const out = await daily.leaveCredits({ today: "2026-12-12" });
    assert.deepEqual(order, ["el", "comp-off"], "one after the other");
    assert.equal(out.failed, 1);
    assert.equal(out.problem, "Earned leave: write conflict. 1 credit(s) could not be saved");
    assert.doesNotMatch(JSON.stringify(out), /[0-9a-f]{24}/, "no ids kept");
  });

  test("missed check-outs and expiry reminders report counts; the index check runs once", async () => {
    mock.method(daily.dailyDeps, "missedPunch", async ({ today }) => ({ today, flagged: 5, dryRun: false }));
    assert.deepEqual(await daily.missedPunch({ today: "2026-12-12" }), { flagged: 5 });
    const indexes = mock.method(daily.dailyDeps, "ensureIndexes", async () => {});
    mock.method(daily.dailyDeps, "expiryReminders", async () => ({ checked: 3, sent: 2, notifications: 4 }));
    assert.deepEqual(await daily.expiryReminders({ today: "2026-12-12" }), { checked: 3, sent: 2 });
    await daily.expiryReminders({ today: "2026-12-13" });
    assert.equal(indexes.mock.callCount(), 1);
  });
});

describe("the page", () => {
  const listWith = ({ runs = [], locks = [], policyStartDate = null } = {}) => {
    mock.method(JobRun, "find", () => chain(runs));
    mock.method(JobLock, "find", () => chain(locks));
    mock.method(runner.runnerDeps, "policySetting", async () => ({ policyStartDate }));
  };

  test("leave credits say plainly why no earned leave is credited until the start date is set", async () => {
    listWith();
    const page = await runner.listJobs({ now: NOW, automatic: true });
    const leave = page.jobs.find((j) => j.key === "leave-credits");
    assert.equal(leave.notice.link, "/leave-policy");
    assert.match(leave.notice.text, /no leave policy start date is set/);
    assert.equal(page.automatic, true);
    assert.equal(page.checkEveryMinutes, 60);
    assert.ok(page.jobs.filter((j) => j.key !== "leave-credits").every((j) => !j.notice));

    mock.restoreAll();
    listWith({ policyStartDate: "2026-04-01" });
    assert.equal((await runner.listJobs({ now: NOW })).jobs.find((j) => j.key === "leave-credits").notice, null);
  });

  test("automatic and manual runs, failures, the day's state and a run its server never finished", async () => {
    const hr = { _id: oid(), name: "Meera Nair" };
    listWith({
      runs: [
        { _id: oid(), job: "missed-punch", status: "failed", trigger: "auto", by: null, startedAt: new Date("2026-12-12T03:00:00Z"), error: "database unreachable" },
        { _id: oid(), job: "missed-punch", status: "done", trigger: "manual", by: hr, startedAt: new Date("2026-12-11T05:00:00Z"), finishedAt: new Date("2026-12-11T05:00:01Z"), result: { flagged: 2 } },
        { _id: oid(), job: "expiry-reminders", status: "running", trigger: "auto", by: null, startedAt: new Date("2026-12-12T02:00:00Z") },
      ],
      locks: [{ job: "missed-punch", state: "failed" }],
      policyStartDate: "2026-04-01",
    });
    const page = await runner.listJobs({ now: NOW, automatic: true });
    const punch = page.jobs.find((j) => j.key === "missed-punch");
    assert.equal(punch.today, "failed");
    assert.deepEqual(punch.lastRuns.map((r) => [r.status, r.trigger, r.by]), [["failed", "auto", null], ["done", "manual", "Meera Nair"]]);
    assert.equal(punch.lastRuns[0].error, "database unreachable");
    assert.equal(punch.lastRuns[1].summary, "2 day(s) flagged as a missed check-out");
    assert.equal(String(punch.lastSuccessAt), String(new Date("2026-12-11T05:00:01Z")));
    assert.equal(page.jobs.find((j) => j.key === "expiry-reminders").lastRuns[0].status, "interrupted");
    assert.equal(page.jobs.find((j) => j.key === "leave-credits").today, "not-run");
  });
});
