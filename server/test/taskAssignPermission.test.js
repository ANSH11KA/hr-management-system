// task_assignment.assign (2026-12-11): assigning to others needs it, and
// reaches as far as the person's task read scope. Reading the
// organisation's tasks alone does not allow assigning them.
import { describe, test } from "node:test";
import assert from "node:assert/strict";

import { DEFAULT_ROLE_PERMISSIONS, NOT_GRANTED_BY_DEFAULT } from "../src/modules/users/permissionDefaults.js";
import { ASSIGN_PERMISSION, assignLevel, checkAssignee, assertCanAddHelper } from "../src/modules/tasks/services/taskAssignmentRules.js";

const ME = "64b000000000000000000001";
const REPORT = { _id: "64b000000000000000000002", employmentStatus: "active" };
const OTHER = { _id: "64b000000000000000000003", employmentStatus: "active" };

describe("task_assignment.assign", () => {
  test("default for HR and Manager only", () => {
    assert.equal(DEFAULT_ROLE_PERMISSIONS.hr.includes(ASSIGN_PERMISSION), true);
    assert.equal(DEFAULT_ROLE_PERMISSIONS.manager.includes(ASSIGN_PERMISSION), true);
    assert.equal(DEFAULT_ROLE_PERMISSIONS.employee.includes(ASSIGN_PERMISSION), false);
    assert.equal(NOT_GRANTED_BY_DEFAULT.includes(ASSIGN_PERMISSION), false);
  });

  test("reach follows the read scope", () => {
    assert.equal(assignLevel(DEFAULT_ROLE_PERMISSIONS.hr), "org");
    assert.equal(assignLevel(DEFAULT_ROLE_PERMISSIONS.manager), "team");
    assert.equal(assignLevel(DEFAULT_ROLE_PERMISSIONS.employee), "own");
    assert.equal(assignLevel([ASSIGN_PERMISSION]), "own", "no read scope: only oneself");
    assert.equal(assignLevel(), "own");
  });

  test("reading the organisation's tasks without the permission assigns only to oneself", () => {
    const director = ["task_assignment.create", "task_assignment.read", "task_assignment.org.read"];
    const level = assignLevel(director);
    assert.equal(level, "own");
    assert.deepEqual(checkAssignee({ level, me: ME, target: { _id: ME, employmentStatus: "active" } }), { isSelfAssigned: true });
    assert.throws(() => checkAssignee({ level, me: ME, target: OTHER }), /only to yourself/);
  });

  test("team: own reports only; organisation: anyone", () => {
    const team = assignLevel(DEFAULT_ROLE_PERMISSIONS.manager);
    assert.deepEqual(checkAssignee({ level: team, me: ME, target: REPORT, reportIds: [REPORT._id] }), { isSelfAssigned: false });
    assert.throws(() => checkAssignee({ level: team, me: ME, target: OTHER, reportIds: [REPORT._id] }), /team members/);
    const org = assignLevel(DEFAULT_ROLE_PERMISSIONS.hr);
    assert.deepEqual(checkAssignee({ level: org, me: ME, target: OTHER }), { isSelfAssigned: false });
  });

  test("adding a helper directly follows the same reach", () => {
    const assignment = { status: "In Progress", assignedBy: "u1", assignedTo: ME, helpers: [] };
    const user = { _id: "u1" };
    assert.throws(() => assertCanAddHelper({ assignment, user, level: assignLevel(["task_assignment.org.read"]), helper: OTHER }), /only people in your team/);
    assert.doesNotThrow(() => assertCanAddHelper({ assignment, user, level: assignLevel(DEFAULT_ROLE_PERMISSIONS.hr), helper: OTHER }));
  });
});
