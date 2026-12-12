// Nobody, in any role, approves or rejects their own leave: HR, a manager,
// a promoted HR or manager, a custom role, an approval-chain role level, a
// functional manager, or HR stepping in for a level. And reviewing leave
// organisation-wide needs leave.review together with leave.org.read, so a
// read-only organisation-wide role is not treated as HR (2026-12-11).
import { describe, test } from "node:test";
import assert from "node:assert/strict";

import { DEFAULT_ROLE_PERMISSIONS } from "../src/modules/users/permissionDefaults.js";
import { assertCanReviewLeave, reviewsLeaveOrgWide } from "../src/modules/leave/services/leaveService.js";
import { assertCanDecideStage } from "../src/modules/leave/services/approvalChainRules.js";

const ME = "64b000000000000000000001";
const ROLE = "64b0000000000000000000aa";
const OWN = /your own leave/;

const reviewerKinds = [
  { name: "HR", permissions: DEFAULT_ROLE_PERMISSIONS.hr },
  { name: "Manager", permissions: DEFAULT_ROLE_PERMISSIONS.manager },
  { name: "Employee", permissions: DEFAULT_ROLE_PERMISSIONS.employee },
  { name: "promoted HR", permissions: [...new Set([...DEFAULT_ROLE_PERMISSIONS.employee, ...DEFAULT_ROLE_PERMISSIONS.hr])] },
  { name: "promoted manager", permissions: [...new Set([...DEFAULT_ROLE_PERMISSIONS.employee, ...DEFAULT_ROLE_PERMISSIONS.manager])] },
  { name: "custom org reviewer", permissions: ["leave.review", "leave.org.read", "leave.override"] },
  { name: "read-only Director", permissions: [...DEFAULT_ROLE_PERMISSIONS.employee, "leave.org.read"] },
];

const roleOf = (permissions) => (reviewsLeaveOrgWide(permissions) ? "hr" : "manager");
const applicantContexts = [
  { applicantIsHr: false, applicantHasManager: false },
  { applicantIsHr: true, applicantHasManager: false },
  { applicantIsHr: true, applicantHasManager: true },
];

describe("nobody approves their own leave", () => {
  for (const kind of reviewerKinds) {
    test(`${kind.name}: the one-level review`, () => {
      for (const context of applicantContexts) {
        assert.throws(
          () =>
            assertCanReviewLeave({
              leaveEmployeeId: ME,
              reviewerRole: roleOf(kind.permissions),
              reviewerEmployeeId: ME,
              // Even if the person were listed in their own reports.
              subordinateIds: [ME],
              ...context,
            }),
          OWN
        );
      }
    });

    test(`${kind.name}: every level of an approval chain`, () => {
      for (const stageKind of ["reporting_manager", "functional_manager", "hr", "role"]) {
        for (const isHr of [false, true]) {
          assert.throws(
            () =>
              assertCanDecideStage({
                stage: { kind: stageKind, role: ROLE },
                reviewer: { employeeId: ME, isHr: roleOf(kind.permissions) === "hr", roleIds: [ROLE], subordinateIds: [ME] },
                applicant: { employeeId: ME, functionalManagerId: ME, isHr, hasManager: isHr },
              }),
            OWN,
            `${stageKind}, applicant HR ${isHr}`
          );
        }
      }
    });
  }
});

describe("reviewing leave organisation-wide needs leave.review and leave.org.read", () => {
  test("built-in roles keep their place", () => {
    assert.equal(reviewsLeaveOrgWide(DEFAULT_ROLE_PERMISSIONS.hr), true);
    assert.equal(reviewsLeaveOrgWide(DEFAULT_ROLE_PERMISSIONS.manager), false);
    assert.equal(reviewsLeaveOrgWide(DEFAULT_ROLE_PERMISSIONS.employee), false);
  });

  test("seeing everyone's leave alone is not reviewing it", () => {
    assert.equal(reviewsLeaveOrgWide(["leave.org.read"]), false);
    assert.equal(reviewsLeaveOrgWide(["leave.review"]), false);
    assert.equal(reviewsLeaveOrgWide(["leave.review", "leave.org.read"]), true);
    assert.equal(reviewsLeaveOrgWide(), false);
  });

  test("a read-only Director's leave is approved by their manager like anyone's", () => {
    const MANAGER = "64b000000000000000000002";
    const DIRECTOR = "64b000000000000000000003";
    // Their manager approves (in chain).
    assert.doesNotThrow(() =>
      assertCanReviewLeave({ leaveEmployeeId: DIRECTOR, reviewerRole: "manager", reviewerEmployeeId: MANAGER, subordinateIds: [DIRECTOR], applicantIsHr: false })
    );
    // And HR may too, as for any employee (before: only their manager chain).
    assert.doesNotThrow(() =>
      assertCanReviewLeave({ leaveEmployeeId: DIRECTOR, reviewerRole: "hr", reviewerEmployeeId: "64b000000000000000000004", applicantIsHr: false })
    );
  });
});
