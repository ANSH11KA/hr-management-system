// Leave approval chain: settings, the stages of a request, and deciding
// them. No database access (the service part stubs the models).
import { afterEach, describe, mock, test } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import {
  LEVEL_KINDS,
  MAX_LEVELS,
  assertCanDecideStage,
  buildStages,
  currentStageIndex,
  decideStage,
  describeChain,
  normaliseApprovalChain,
} from "../src/modules/leave/services/approvalChainRules.js";
import { decideLeave } from "../src/modules/leave/services/leaveService.js";
import LeavePolicySetting from "../src/modules/leave/models/LeavePolicySetting.js";
import LeaveRequest from "../src/modules/leave/models/LeaveRequest.js";
import Employee from "../src/modules/employees/models/Employee.js";
import User from "../src/modules/users/models/User.js";
import { buildLeaveNotifications } from "../src/modules/leave/services/leaveNotifications.js";
import { LEAVE_NOTIFICATION_TYPES } from "../src/modules/notifications/models/Notification.js";
import { logger } from "../src/shared/utils/logger.js";

const FINANCE = "64b0000000000000000000f1";
const ROLES = new Map([[FINANCE, "Finance head"]]);

describe("approval chain settings", () => {
  test("empty is the default (today's one-step review)", () => {
    assert.deepEqual(normaliseApprovalChain([], ROLES), { errors: {}, values: [] });
    assert.equal(describeChain([]), "Reporting manager (HR when there is none)");
    assert.deepEqual(new LeavePolicySetting({}).toObject().approvalChain, []);
  });

  test("levels in order, labelled; a role level names its role", () => {
    const { errors, values } = normaliseApprovalChain(
      [{ kind: "reporting_manager" }, { kind: "functional_manager" }, { kind: "role", role: FINANCE }, { kind: "hr" }],
      ROLES
    );
    assert.deepEqual(errors, {});
    assert.deepEqual(values, [
      { kind: "reporting_manager", role: null, label: "Reporting manager" },
      { kind: "functional_manager", role: null, label: "Functional manager" },
      { kind: "role", role: FINANCE, label: "Finance head" },
      { kind: "hr", role: null, label: "HR" },
    ]);
    assert.equal(describeChain(values), "Reporting manager → Functional manager → Finance head → HR");
  });

  test("refused: unknown kinds or roles, repeats, too many, not a list", () => {
    assert.ok(normaliseApprovalChain([{ kind: "ceo" }], ROLES).errors["approvalChain.0"]);
    assert.ok(normaliseApprovalChain([{ kind: "role" }], ROLES).errors["approvalChain.0"]);
    assert.ok(normaliseApprovalChain([{ kind: "role", role: "64b0000000000000000000f9" }], ROLES).errors["approvalChain.0"]);
    assert.ok(normaliseApprovalChain([{ kind: "hr" }, { kind: "hr" }], ROLES).errors["approvalChain.1"]);
    const many = Array.from({ length: MAX_LEVELS + 1 }, () => ({ kind: "hr" }));
    assert.match(normaliseApprovalChain(many, ROLES).errors.approvalChain, /At most 5/);
    assert.ok(normaliseApprovalChain("hr", ROLES).errors.approvalChain);
  });

  test("the model accepts every kind", () => {
    for (const kind of LEVEL_KINDS) {
      const setting = new LeavePolicySetting({ approvalChain: [{ kind }] });
      assert.equal(setting.validateSync(), undefined, kind);
    }
  });
});

const APPLICANT = "64b0000000000000000000e1";
const MANAGER = "64b0000000000000000000e2";
const FM = "64b0000000000000000000e3";
const HR_EMP = "64b0000000000000000000e4";
const chain = [
  { kind: "reporting_manager", label: "Reporting manager" },
  { kind: "functional_manager", label: "Functional manager" },
  { kind: "role", role: FINANCE, label: "Finance head" },
  { kind: "hr", label: "HR" },
];
const applicant = { employeeId: APPLICANT, functionalManagerId: FM, isHr: false, hasManager: false };
const reviewer = (fields) => ({ employeeId: null, isHr: false, roleIds: [], subordinateIds: [], ...fields });
const forbidden = (error) => error.statusCode === 403;

describe("stages of a request", () => {
  test("snapshot of the chain; no functional manager: that level is skipped", () => {
    const stages = buildStages(chain, { hasFunctionalManager: false });
    assert.deepEqual(
      stages.map((stage) => [stage.kind, stage.status]),
      [
        ["reporting_manager", "Pending"],
        ["functional_manager", "Skipped"],
        ["role", "Pending"],
        ["hr", "Pending"],
      ]
    );
    assert.equal(currentStageIndex(stages), 0);
    assert.deepEqual(buildStages([], {}), [], "no chain: one-step review");
    assert.deepEqual(buildStages([{ kind: "functional_manager" }], {}), [], "everything skipped: one-step review");
  });

  test("each level's own approver", () => {
    const [rm, fm, role, hr] = buildStages(chain, { hasFunctionalManager: true });
    assert.equal(assertCanDecideStage({ stage: rm, reviewer: reviewer({ employeeId: MANAGER, subordinateIds: [APPLICANT] }), applicant }), "approver");
    assert.equal(assertCanDecideStage({ stage: fm, reviewer: reviewer({ employeeId: FM }), applicant }), "approver");
    assert.equal(assertCanDecideStage({ stage: role, reviewer: reviewer({ roleIds: [FINANCE] }), applicant }), "approver");
    assert.equal(assertCanDecideStage({ stage: hr, reviewer: reviewer({ employeeId: HR_EMP, isHr: true }), applicant }), "approver");
  });

  test("others are refused; HR steps in for any level as the fallback", () => {
    const [rm, fm, role] = buildStages(chain, { hasFunctionalManager: true });
    assert.throws(() => assertCanDecideStage({ stage: fm, reviewer: reviewer({ employeeId: MANAGER, subordinateIds: [APPLICANT] }), applicant }), /waiting for Functional manager/);
    assert.throws(() => assertCanDecideStage({ stage: role, reviewer: reviewer({ employeeId: FM }), applicant }), forbidden);
    assert.throws(() => assertCanDecideStage({ stage: buildStages(chain, { hasFunctionalManager: true })[3], reviewer: reviewer({ employeeId: MANAGER, subordinateIds: [APPLICANT] }), applicant }), forbidden);
    for (const stage of [rm, fm, role]) {
      assert.equal(assertCanDecideStage({ stage, reviewer: reviewer({ employeeId: HR_EMP, isHr: true }), applicant }), "hr_fallback");
    }
  });

  test("never one's own leave; an HR colleague's manager level stays with the manager", () => {
    const [rm, , , hr] = buildStages(chain, { hasFunctionalManager: true });
    assert.throws(() => assertCanDecideStage({ stage: hr, reviewer: reviewer({ employeeId: APPLICANT, isHr: true }), applicant }), /your own leave/);
    const hrApplicant = { ...applicant, isHr: true, hasManager: true };
    assert.throws(() => assertCanDecideStage({ stage: rm, reviewer: reviewer({ employeeId: HR_EMP, isHr: true }), applicant: hrApplicant }), /approved by their manager/);
    assert.equal(assertCanDecideStage({ stage: hr, reviewer: reviewer({ employeeId: HR_EMP, isHr: true }), applicant: hrApplicant }), "approver");
    const hrNoManager = { ...applicant, isHr: true, hasManager: false };
    assert.equal(assertCanDecideStage({ stage: rm, reviewer: reviewer({ employeeId: HR_EMP, isHr: true }), applicant: hrNoManager }), "hr_fallback");
  });

  test("approve moves to the next pending level (skipping skipped ones); the last approves; a rejection ends it", () => {
    const stages = buildStages(chain, { hasFunctionalManager: false });
    const first = decideStage(stages, { status: "Approved", userId: "u1", note: "ok" });
    assert.equal(first.outcome, null);
    assert.equal(first.next, 2);
    assert.equal(first.stages[0].status, "Approved");
    assert.equal(first.stages[0].decidedBy, "u1");
    const second = decideStage(first.stages, { status: "Approved", userId: "u2", viaFallback: true });
    assert.equal(second.stages[2].viaFallback, true);
    const last = decideStage(second.stages, { status: "Approved", userId: "u3" });
    assert.equal(last.outcome, "Approved");
    assert.throws(() => decideStage(last.stages, { status: "Approved", userId: "u4" }), (error) => error.statusCode === 409);

    const rejected = decideStage(stages, { status: "Rejected", userId: "u1", note: "Busy month" });
    assert.equal(rejected.outcome, "Rejected");
    assert.equal(rejected.stages[2].status, "Pending", "later levels untouched");
  });
});

describe("deciding a staged request (models stubbed)", () => {
  afterEach(() => mock.restoreAll());

  const query = (value) => {
    const q = { select: () => q, lean: () => q, session: () => q, populate: () => q, then: (resolve, reject) => Promise.resolve(value).then(resolve, reject) };
    return q;
  };

  test("the functional manager approves level 1 of 2: still pending, now waiting for HR", async () => {
    mock.method(mongoose, "startSession", async () => ({ withTransaction: async (work) => work(), endSession: async () => {} }));
    const save = mock.fn(async () => {});
    const leave = {
      _id: "64b0000000000000000000a9",
      employee: APPLICANT,
      status: "Pending",
      startDate: new Date("2026-12-14T00:00:00+05:30"),
      endDate: new Date("2026-12-14T00:00:00+05:30"),
      approvalStages: buildStages([{ kind: "functional_manager", label: "Functional manager" }, { kind: "hr", label: "HR" }], { hasFunctionalManager: true }),
      reviewHistory: [],
      currentApprovers: ["someone"],
      save,
    };
    mock.method(LeaveRequest, "findById", () => query(leave));
    // Applicant without a login (so no permission lookups), with a functional manager.
    mock.method(Employee, "findById", () => query({ _id: APPLICANT, user: null, manager: MANAGER, functionalManager: FM }));
    mock.method(User, "findById", () => query({ roles: [] }));
    mock.method(logger, "error", () => {}); // the notification (no database) only logs

    const result = await decideLeave({ id: leave._id, status: "Approved", reviewNote: "Fine by me", userId: "u-fm", reviewerRole: "manager", managerEmployeeId: FM, reviewerEmployeeId: FM });
    assert.equal(result.status, "Pending");
    assert.deepEqual(result.approvalStages.map((stage) => stage.status), ["Approved", "Pending"]);
    assert.deepEqual(result.currentApprovers, [], "HR level: every HR user");
    assert.equal(result.reviewHistory[0].stageLabel, "Functional manager");
    assert.equal(save.mock.callCount(), 1);
  });

  test("a manager who isn't the functional manager is refused at that level", async () => {
    mock.method(mongoose, "startSession", async () => ({ withTransaction: async (work) => work(), endSession: async () => {} }));
    const leave = {
      employee: APPLICANT,
      status: "Pending",
      approvalStages: buildStages([{ kind: "functional_manager", label: "Functional manager" }], { hasFunctionalManager: true }),
      reviewHistory: [],
      save: async () => {},
    };
    mock.method(LeaveRequest, "findById", () => query(leave));
    mock.method(Employee, "findById", () => query({ _id: APPLICANT, user: null, manager: MANAGER, functionalManager: FM }));
    mock.method(User, "findById", () => query({ roles: [] }));
    await assert.rejects(
      decideLeave({ id: "64b0000000000000000000a9", status: "Approved", reviewNote: "", userId: "u-m", reviewerRole: "manager", managerEmployeeId: MANAGER, reviewerEmployeeId: MANAGER }),
      /waiting for Functional manager/
    );
  });
});

describe("approval chain notifications", () => {
  const applicantUser = "64b00000000000000000c001";
  const fmUser = "64b00000000000000000c002";
  const financeUsers = ["64b00000000000000000c003", "64b00000000000000000c004"];
  const person = { userId: applicantUser, name: "Asha Rao", employeeId: APPLICANT };
  const twoLevels = () => buildStages([{ kind: "functional_manager", label: "Functional manager" }, { kind: "role", role: FINANCE, label: "Finance head" }], { hasFunctionalManager: true });
  const leave = (fields) => ({
    _id: "64b0000000000000000000a9",
    startDate: new Date("2026-12-14T00:00:00+05:30"),
    endDate: new Date("2026-12-14T00:00:00+05:30"),
    requestedDays: 1,
    ...fields,
  });
  const build = (fields) => buildLeaveNotifications({ typeName: "Earned leave", applicant: person, approverUserId: "64b00000000000000000c0ff", ...fields });

  test("submitted: to the first level's approvers, not the reporting manager", () => {
    const sent = build({ event: "submitted", leave: leave({ approvalStages: twoLevels(), currentApprovers: [fmUser] }), actorUserId: applicantUser });
    assert.deepEqual(sent.map((n) => String(n.recipient)), [fmUser]);
    assert.match(sent[0].message, /Waiting for your review \(Functional manager\)/);
  });

  test("a level approved: the next level's approvers and the applicant hear", () => {
    const { stages } = decideStage(twoLevels(), { status: "Approved", userId: fmUser });
    const sent = build({ event: "stage_approved", leave: leave({ approvalStages: stages, currentApprovers: financeUsers }), actorUserId: fmUser });
    assert.deepEqual(sent.map((n) => String(n.recipient)), [...financeUsers, applicantUser]);
    assert.match(sent[0].message, /approved by Functional manager and is waiting for your review \(Finance head\)/);
    assert.equal(sent[2].type, "LEAVE_STAGE_APPROVED");
    assert.match(sent[2].message, /Next: Finance head/);
  });

  test("an HR level (no named users): the HR inbox", () => {
    const stages = buildStages([{ kind: "hr", label: "HR" }], {});
    const [toHr] = build({ event: "submitted", leave: leave({ approvalStages: stages, currentApprovers: [] }), actorUserId: applicantUser });
    assert.equal(toHr.recipientRole, "hr");
    assert.equal(toHr.recipient, null);
  });

  test("cancelling a pending staged request tells the current level", () => {
    const sent = build({ event: "cancelled", leave: leave({ approvalStages: twoLevels(), currentApprovers: [fmUser] }), actorUserId: applicantUser });
    assert.deepEqual(sent.map((n) => String(n.recipient)), [fmUser]);
  });

  test("the model accepts the new type", () => {
    assert.ok(LEAVE_NOTIFICATION_TYPES.includes("LEAVE_STAGE_APPROVED"));
  });
});
