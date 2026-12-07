// Employment lifecycle rules. No database access.
import { describe, test } from "node:test";
import assert from "node:assert/strict";

import {
  addMonths,
  initialEmployment,
  lifecycleView,
  planLifecycleAction,
  stageOf,
} from "../src/modules/employees/services/lifecycleRules.js";
import { planMonthlyCredits } from "../src/modules/leave/services/leaveRules.js";

const TODAY = "2026-12-10";

const plan = (employee, body) => planLifecycleAction({ employee: { joiningDate: "2026-06-01", ...employee }, body, today: TODAY, userId: "u1", now: new Date("2026-12-10T05:00:00Z") });

const rejects = (fn, statusCode, field) =>
  assert.throws(fn, (error) => {
    assert.equal(error.statusCode, statusCode);
    if (field) assert.ok(error.fields?.[field], `expected a message for ${field}, got ${JSON.stringify(error.fields)}`);
    return true;
  });

const probation = { employmentStatus: "probation", employment: { stage: "probation", probationEndDate: "2026-12-01" } };
const confirmed = { employmentStatus: "active", employment: { stage: "confirmed" } };

describe("stages", () => {
  test("addMonths clamps to the month's end", () => {
    assert.equal(addMonths("2026-01-31", 1), "2026-02-28");
    assert.equal(addMonths("2028-01-31", 1), "2028-02-29");
    assert.equal(addMonths("2026-06-15", 6), "2026-12-15");
    assert.equal(addMonths("2026-11-30", 3), "2027-02-28");
  });

  test("a new hire starts on probation or confirmed", () => {
    assert.deepEqual(initialEmployment({ joiningDate: "2026-06-01", probationMonths: "6" }), {
      employmentStatus: "probation",
      employment: { stage: "probation", probationEndDate: "2026-12-01", history: [] },
    });
    assert.deepEqual(initialEmployment({ joiningDate: "2026-06-01", probationMonths: 0 }), {
      employmentStatus: "active",
      employment: { stage: "confirmed", confirmationDate: "2026-06-01", history: [] },
    });
  });

  test("records from before lifecycles, and direct status edits", () => {
    assert.equal(stageOf({ employmentStatus: "active" }), "confirmed");
    assert.equal(stageOf({ employmentStatus: "probation" }), "probation");
    assert.equal(stageOf({ employmentStatus: "inactive", employment: { stage: "confirmed" } }), "exited");
    assert.equal(stageOf({ employmentStatus: "terminated" }), "exited");
    // Reactivated by editing the status: no longer exited.
    assert.equal(stageOf({ employmentStatus: "active", employment: { stage: "exited" } }), "confirmed");
    assert.equal(stageOf({ employmentStatus: "active", employment: { stage: "notice_period" } }), "notice_period");
  });

  test("the view lists the actions possible now, newest history first", () => {
    const view = lifecycleView({ ...probation, employment: { ...probation.employment, history: [{ action: "a" }, { action: "b" }] } });
    assert.equal(view.stage, "probation");
    assert.deepEqual(view.actions, ["confirm", "extend_probation", "start_notice", "exit"]);
    assert.deepEqual(view.history.map((item) => item.action), ["b", "a"]);
    assert.deepEqual(lifecycleView({ employmentStatus: "inactive" }).actions, ["rejoin"]);
  });
});

describe("confirm and extend probation", () => {
  test("confirm sets active and the confirmation date", () => {
    const { set, history, userActive } = plan(probation, { action: "confirm" });
    assert.deepEqual(set, { employmentStatus: "active", "employment.stage": "confirmed", "employment.confirmationDate": TODAY });
    assert.equal(history.fromStage, "probation");
    assert.equal(history.toStage, "confirmed");
    assert.equal(history.by, "u1");
    assert.equal(userActive, undefined);
    assert.equal(plan(probation, { action: "confirm", effectiveDate: "2026-12-01" }).set["employment.confirmationDate"], "2026-12-01");
    rejects(() => plan(probation, { action: "confirm", effectiveDate: "2026-05-01" }), 400, "effectiveDate");
  });

  test("only from probation", () => {
    rejects(() => plan(confirmed, { action: "confirm" }), 409);
    rejects(() => plan(confirmed, { action: "extend_probation", probationEndDate: "2027-01-01", reason: "x" }), 409);
  });

  test("extending needs a later date and a reason", () => {
    const { set } = plan(probation, { action: "extend_probation", probationEndDate: "2027-03-01", reason: "More time on targets" });
    assert.equal(set["employment.probationEndDate"], "2027-03-01");
    rejects(() => plan(probation, { action: "extend_probation", probationEndDate: "2026-11-01", reason: "More time" }), 400, "probationEndDate");
    rejects(() => plan(probation, { action: "extend_probation", probationEndDate: "2027-03-01" }), 400, "reason");
  });
});

describe("notice and exit", () => {
  const onNotice = {
    employmentStatus: "active",
    employment: { stage: "notice_period", stageBeforeNotice: "confirmed", lastWorkingDate: "2026-12-31", exitType: "resignation", exitReason: "Moving cities" },
  };

  test("notice keeps employmentStatus and records the dates", () => {
    const { set, history } = plan(confirmed, { action: "start_notice", lastWorkingDate: "2026-12-31", reason: "Moving cities" });
    assert.equal(set.employmentStatus, undefined, "still working everywhere else");
    assert.equal(set["employment.stage"], "notice_period");
    assert.equal(set["employment.stageBeforeNotice"], "confirmed");
    assert.equal(set["employment.noticeStartDate"], TODAY);
    assert.equal(set["employment.lastWorkingDate"], "2026-12-31");
    assert.equal(set["employment.exitType"], "resignation");
    assert.equal(history.effectiveDate, TODAY);
  });

  test("notice needs a last working day not before its start, a known type and a reason", () => {
    rejects(() => plan(confirmed, { action: "start_notice", reason: "x y z" }), 400, "lastWorkingDate");
    rejects(() => plan(confirmed, { action: "start_notice", noticeStartDate: "2026-12-10", lastWorkingDate: "2026-12-09", reason: "abc" }), 400, "lastWorkingDate");
    rejects(() => plan(confirmed, { action: "start_notice", lastWorkingDate: "2026-12-31", exitType: "fired", reason: "abc" }), 400, "exitType");
    rejects(() => plan(confirmed, { action: "start_notice", lastWorkingDate: "2026-12-31" }), 400, "reason");
    rejects(() => plan(onNotice, { action: "start_notice", lastWorkingDate: "2026-12-31", reason: "abc" }), 409);
  });

  test("withdrawing returns to the stage before notice", () => {
    assert.equal(plan(onNotice, { action: "withdraw_notice", reason: "Stayed" }).set["employment.stage"], "confirmed");
    const fromProbation = { ...onNotice, employment: { ...onNotice.employment, stageBeforeNotice: "probation" } };
    assert.equal(plan(fromProbation, { action: "withdraw_notice", reason: "Stayed" }).set["employment.stage"], "probation");
    assert.equal(plan(onNotice, { action: "withdraw_notice", reason: "Stayed" }).set["employment.lastWorkingDate"], null);
  });

  test("exit only on or after the last working day", () => {
    rejects(() => plan(onNotice, { action: "exit" }), 400, "lastWorkingDate");
    const early = { ...onNotice, employment: { ...onNotice.employment, lastWorkingDate: "2026-12-09" } };
    const { set, userActive, history } = plan(early, { action: "exit" });
    assert.equal(set.employmentStatus, "inactive");
    assert.equal(set["employment.stage"], "exited");
    assert.equal(set["employment.exitDate"], "2026-12-10");
    assert.equal(set["employment.exitType"], "resignation", "kept from the notice");
    assert.equal(set["employment.exitReason"], "Moving cities");
    assert.equal(userActive, false, "login deactivated");
    assert.equal(history.effectiveDate, "2026-12-09");
  });

  test("every exit type ends as inactive, including termination", () => {
    const { set } = plan(confirmed, { action: "exit", lastWorkingDate: TODAY, exitType: "termination", reason: "Policy breach" });
    assert.equal(set.employmentStatus, "inactive");
    assert.equal(set["employment.exitType"], "termination");
  });

  test("a direct exit needs a date and a reason; nothing after exited", () => {
    rejects(() => plan(confirmed, { action: "exit", reason: "abc" }), 400, "lastWorkingDate");
    rejects(() => plan(confirmed, { action: "exit", lastWorkingDate: TODAY }), 400, "reason");
    rejects(() => plan({ employmentStatus: "inactive" }, { action: "confirm" }), 409);
    rejects(() => plan(confirmed, { action: "fly" }), 400);
  });
});

describe("rejoin", () => {
  const exited = {
    joiningDate: "2024-01-15",
    employmentStatus: "inactive",
    employment: { stage: "exited", lastWorkingDate: "2026-06-30", exitDate: "2026-07-01", exitType: "resignation", exitReason: "Higher studies" },
  };

  test("only from exited", () => {
    rejects(() => plan(confirmed, { action: "rejoin", rejoinDate: TODAY, stage: "confirmed", reason: "Back" }), 409);
    rejects(() => plan(probation, { action: "rejoin", rejoinDate: TODAY, stage: "confirmed", reason: "Back" }), 409);
  });

  test("a new stint: the old one is kept, exit fields cleared, login back on", () => {
    const { set, history, userActive, push } = plan(exited, {
      action: "rejoin",
      rejoinDate: "2026-12-01",
      stage: "probation",
      probationEndDate: "2027-03-01",
      reason: "Rehired after studies",
    });
    assert.equal(userActive, true);
    assert.deepEqual(push, {
      "employment.previousStints": {
        joiningDate: "2024-01-15",
        lastWorkingDate: "2026-06-30",
        exitDate: "2026-07-01",
        exitType: "resignation",
        exitReason: "Higher studies",
      },
    });
    assert.equal(set.employmentStatus, "probation");
    assert.equal(set.joiningDate, "2026-12-01");
    assert.equal(set["employment.stage"], "probation");
    assert.equal(set["employment.probationEndDate"], "2027-03-01");
    assert.equal(set["employment.exitDate"], null);
    assert.equal(set["employment.lastWorkingDate"], null);
    assert.equal(set["employment.exitType"], null);
    assert.deepEqual([history.action, history.fromStage, history.toStage, history.effectiveDate], ["rejoin", "exited", "probation", "2026-12-01"]);
  });

  test("the original joining date is kept, and stays the first one after a second rejoin", () => {
    const body = { action: "rejoin", rejoinDate: TODAY, stage: "confirmed", reason: "Rehired" };
    assert.equal(plan(exited, body).set.originalJoiningDate, "2024-01-15");
    const twice = { ...exited, joiningDate: "2025-03-01", originalJoiningDate: "2024-01-15" };
    assert.equal(plan(twice, body).set.originalJoiningDate, "2024-01-15");
    const view = lifecycleView({ ...twice, employmentStatus: "active", employment: { stage: "confirmed" } });
    assert.deepEqual([view.joiningDate, view.originalJoiningDate], ["2025-03-01", "2024-01-15"]);
  });

  test("EL credits count from the new joining date", () => {
    // Credited during the first stint: Jan–Jun 2026. Rejoined 1 Dec 2026.
    const credited = new Set(["2026-01", "2026-02", "2026-03", "2026-04", "2026-05", "2026-06"]);
    const months = planMonthlyCredits({ joiningDate: "2026-12-01", policyStartDate: "2026-01-01", today: "2026-12-31", creditedMonths: credited });
    assert.deepEqual(months, ["2026-12"]);
  });

  test("straight to confirmed", () => {
    const { set } = plan(exited, { action: "rejoin", rejoinDate: TODAY, stage: "confirmed", reason: "Rehired" });
    assert.equal(set.employmentStatus, "active");
    assert.equal(set["employment.confirmationDate"], TODAY);
    assert.equal(set["employment.probationEndDate"], null);
  });

  test("checks: date not ahead, after the last working day, probation end, stage and reason", () => {
    const body = { action: "rejoin", rejoinDate: TODAY, stage: "confirmed", reason: "Rehired" };
    rejects(() => plan(exited, { ...body, rejoinDate: "2026-12-11" }), 400, "rejoinDate");
    rejects(() => plan(exited, { ...body, rejoinDate: "2026-06-30" }), 400, "rejoinDate");
    rejects(() => plan(exited, { ...body, rejoinDate: undefined }), 400, "rejoinDate");
    rejects(() => plan(exited, { ...body, stage: "probation" }), 400, "probationEndDate");
    rejects(() => plan(exited, { ...body, stage: "probation", probationEndDate: TODAY }), 400, "probationEndDate");
    rejects(() => plan(exited, { ...body, stage: "notice_period" }), 400, "stage");
    rejects(() => plan(exited, { ...body, reason: "" }), 400, "reason");
  });

  test("someone deactivated before lifecycles (no exit dates) can rejoin", () => {
    const { set } = plan({ employmentStatus: "terminated" }, { action: "rejoin", rejoinDate: TODAY, stage: "confirmed", reason: "Rehired" });
    assert.equal(set.employmentStatus, "active");
  });
});
