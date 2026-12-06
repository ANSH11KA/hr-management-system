// Escalation to HR: an HR user's leave or attendance correction goes to
// their manager chain only if someone in it can review; otherwise to any
// HR user except the requester. Fake models, no database.
import { describe, test } from "node:test";
import assert from "node:assert/strict";

import { chainHasReviewer } from "../src/modules/employees/services/reviewerChain.js";
import { assertCanReviewLeave } from "../src/modules/leave/services/leaveService.js";
import { assertCanReviewRegularisation, assertCanReviewFullDay } from "../src/modules/attendance/services/regularisationRules.js";

// findById(id).select().session().lean() over plain objects.
const fakeModel = (docs) => ({
  findById: (id) => {
    const query = { select: () => query, session: () => query, lean: async () => docs[String(id)] ?? null };
    return query;
  },
});

// h: the HR requester. Each case sets who is above them.
const world = ({ employees, users = {}, permissions = {} }) => ({
  EmployeeModel: fakeModel(employees),
  UserModel: fakeModel(users),
  permissionsOf: async (userId) => permissions[userId] || [],
});

const REVIEW = "leave.review";

describe("chainHasReviewer", () => {
  test("a manager who can review: yes", async () => {
    const deps = world({
      employees: { h: { manager: "m" }, m: { user: "um", employmentStatus: "active" } },
      users: { um: { isActive: true } },
      permissions: { um: [REVIEW] },
    });
    assert.equal(await chainHasReviewer("h", REVIEW, deps), true);
  });

  test("no manager: no", async () => {
    assert.equal(await chainHasReviewer("h", REVIEW, world({ employees: { h: {} } })), false);
  });

  test("the only manager has an employee-role account (can't review): no, so it escalates to HR", async () => {
    const deps = world({
      employees: { h: { manager: "m" }, m: { user: "um", employmentStatus: "active" } },
      users: { um: { isActive: true } },
      permissions: { um: ["leave.apply"] },
    });
    assert.equal(await chainHasReviewer("h", REVIEW, deps), false);
  });

  test("a manager who can't review, but their manager can: yes (further up)", async () => {
    const deps = world({
      employees: {
        h: { manager: "m" },
        m: { user: "um", manager: "d", employmentStatus: "active" },
        d: { user: "ud", employmentStatus: "probation" },
      },
      users: { um: { isActive: true }, ud: { isActive: true } },
      permissions: { um: [], ud: [REVIEW] },
    });
    assert.equal(await chainHasReviewer("h", REVIEW, deps), true);
  });

  test("a deactivated account, or an inactive manager, doesn't count; the walk stops at an inactive manager", async () => {
    const deactivated = world({
      employees: { h: { manager: "m" }, m: { user: "um", employmentStatus: "active" } },
      users: { um: { isActive: false } },
      permissions: { um: [REVIEW] },
    });
    assert.equal(await chainHasReviewer("h", REVIEW, deactivated), false);

    const inactiveInBetween = world({
      employees: {
        h: { manager: "m" },
        m: { user: "um", manager: "d", employmentStatus: "exited" },
        d: { user: "ud", employmentStatus: "active" },
      },
      users: { um: { isActive: true }, ud: { isActive: true } },
      permissions: { um: [REVIEW], ud: [REVIEW] },
    });
    assert.equal(await chainHasReviewer("h", REVIEW, inactiveInBetween), false, "d doesn't count h among their reports");
  });

  test("a manager with no user account is skipped; a loop in the reporting lines ends the walk", async () => {
    const noAccount = world({
      employees: { h: { manager: "m" }, m: { manager: "d", employmentStatus: "active" }, d: { user: "ud", employmentStatus: "active" } },
      users: { ud: { isActive: true } },
      permissions: { ud: [REVIEW] },
    });
    assert.equal(await chainHasReviewer("h", REVIEW, noAccount), true);

    const loop = world({
      employees: { h: { manager: "m" }, m: { user: "um", manager: "h", employmentStatus: "active" } },
      users: { um: { isActive: true } },
      permissions: { um: [] },
    });
    assert.equal(await chainHasReviewer("h", REVIEW, loop), false);
  });

  test("the requester's own review permission never counts", async () => {
    const selfManaged = world({
      employees: { h: { manager: "h", user: "uh", employmentStatus: "active" } },
      users: { uh: { isActive: true } },
      permissions: { uh: [REVIEW] },
    });
    assert.equal(await chainHasReviewer("h", REVIEW, selfManaged), false);
  });
});

// With no reviewer in the chain (has-manager false), any HR user except
// the requester approves; with one, only the chain does.
describe("escalation in the review rules", () => {
  test("leave: no reviewer in the chain -> another HR user approves, never the requester", () => {
    const escalated = { leaveEmployeeId: "h", applicantIsHr: true, applicantHasManager: false };
    assert.doesNotThrow(() => assertCanReviewLeave({ ...escalated, reviewerRole: "hr", reviewerEmployeeId: "h2" }));
    assert.throws(() => assertCanReviewLeave({ ...escalated, reviewerRole: "hr", reviewerEmployeeId: "h" }), { statusCode: 403 });
    // the employee-role manager can't (and the route needs leave.review anyway)
    assert.throws(() => assertCanReviewLeave({ ...escalated, reviewerRole: "manager", reviewerEmployeeId: "x", subordinateIds: [] }), { statusCode: 403 });
  });

  test("leave: a reviewer in the chain -> other HR users can't", () => {
    const inChain = { leaveEmployeeId: "h", applicantIsHr: true, applicantHasManager: true };
    assert.throws(() => assertCanReviewLeave({ ...inChain, reviewerRole: "hr", reviewerEmployeeId: "h2", subordinateIds: [] }), { statusCode: 403 });
    assert.doesNotThrow(() => assertCanReviewLeave({ ...inChain, reviewerRole: "manager", reviewerEmployeeId: "d", subordinateIds: ["m", "h"] }));
  });

  test("attendance corrections (times and Full day): the same", () => {
    const escalated = { requestEmployeeId: "h", requesterIsHr: true, requesterHasManager: false };
    assert.doesNotThrow(() => assertCanReviewRegularisation({ ...escalated, reviewerEmployeeId: "h2", orgWide: true }));
    assert.doesNotThrow(() => assertCanReviewFullDay({ ...escalated, isHr: true, reviewerEmployeeId: "h2" }));
    assert.throws(() => assertCanReviewRegularisation({ ...escalated, reviewerEmployeeId: "h", orgWide: true }), { statusCode: 403 });
    assert.throws(() => assertCanReviewFullDay({ ...escalated, isHr: true, reviewerEmployeeId: "h" }), { statusCode: 403 });
  });
});
