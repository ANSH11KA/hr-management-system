import { test } from "node:test";
import assert from "node:assert/strict";

import { headerLine, runLine, todayLine } from "./jobsView.js";

const at = "2026-12-12T04:30:00Z"; // 10:00 IST

test("a run: automatic or by whom, its result or its failure", () => {
  assert.deepEqual(runLine(null), { text: "Never run", tone: "muted" });
  const done = runLine({ startedAt: at, trigger: "auto", status: "done", summary: "3 day(s) flagged as a missed check-out" });
  assert.equal(done.tone, "ok");
  assert.match(done.text, /^12 Dec, 10:00 am, automatically: 3 day\(s\) flagged/i);
  const failed = runLine({ startedAt: at, trigger: "manual", by: "Meera Nair", status: "failed", error: "database unreachable" });
  assert.equal(failed.tone, "bad");
  assert.match(failed.text, /by Meera Nair: failed\. database unreachable$/);
  assert.match(runLine({ startedAt: at, trigger: "auto", status: "interrupted" }).text, /stopped before it finished/);
});

test("today: automatic jobs say where they stand; off servers and reminder jobs say Run now", () => {
  const job = { automatic: true, today: "failed" };
  assert.equal(todayLine(job, true), "Failed today: tried again at the next hourly check.");
  assert.equal(todayLine({ ...job, today: "done" }, true), "Done for today.");
  assert.match(todayLine({ ...job, today: "not-run" }, true), /next check/);
  assert.match(todayLine(job, false), /off on this server/);
  assert.equal(todayLine({ automatic: false }, true), "Runs only when you press Run now.");
});

test("the header says whether this server runs them", () => {
  assert.match(headerLine({ automatic: true, checkEveryMinutes: 60 }), /every 60 minutes/);
  assert.match(headerLine({ automatic: false }), /off on this server/);
});
