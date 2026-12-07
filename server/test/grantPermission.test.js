import { describe, test } from "node:test";
import assert from "node:assert/strict";

import { describeHolders, parseGrantArgs, planGrant } from "../src/modules/users/services/permissionGrant.js";

describe("grantPermission arguments", () => {
  test("grant, revoke and list", () => {
    assert.deepEqual(parseGrantArgs(["A@Company.com", "organization.company.approve", "--reason", " Second approver "]), {
      mode: "grant",
      email: "a@company.com",
      code: "organization.company.approve",
      reason: "Second approver",
    });
    assert.deepEqual(parseGrantArgs(["--revoke", "a@company.com", "organization.company.approve", "--reason=Left the team"]).mode, "revoke");
    assert.deepEqual(parseGrantArgs(["a@company.com", "leave.apply"]), { mode: "grant", email: "a@company.com", code: "leave.apply", reason: "" });
    assert.deepEqual(parseGrantArgs(["--list", "organization.company.approve"]), { mode: "list", code: "organization.company.approve" });
  });

  test("a sensitive permission needs --reason (grant and revoke)", () => {
    assert.match(parseGrantArgs(["a@company.com", "salary.read"]).error, /sensitive permission: give a reason/);
    assert.match(parseGrantArgs(["--revoke", "a@company.com", "payroll.approve", "--reason", "no"]).error, /at least 5/);
    assert.match(parseGrantArgs(["a@company.com", "salary.read", "--reason"]).error, /needs the reason/);
    assert.equal(parseGrantArgs(["a@company.com", "salary.read", "--reason", "Payroll cover"]).reason, "Payroll cover");
  });

  test("refuses unknown permissions, options and shapes", () => {
    assert.match(parseGrantArgs(["a@company.com", "everything.admin"]).error, /Unknown permission/);
    assert.match(parseGrantArgs(["--force", "a@company.com", "leave.apply"]).error, /Unknown option --force/);
    assert.match(parseGrantArgs(["--list", "--revoke", "leave.apply"]).error, /one of --revoke or --list/);
    assert.match(parseGrantArgs(["a@company.com"]).error, /email and a permission/);
    assert.match(parseGrantArgs(["not-an-email", "leave.apply"]).error, /isn't an email/);
    assert.match(parseGrantArgs(["--list"]).error, /one permission/);
  });
});

describe("planGrant", () => {
  const permission = { _id: "p1", code: "organization.company.approve" };
  const user = (extra = {}) => ({ email: "a@company.com", directPermissions: [], deniedPermissions: [], ...extra });

  test("grant adds once", () => {
    assert.equal(planGrant({ mode: "grant", user: user(), permission }).change, "add");
    assert.equal(planGrant({ mode: "grant", user: user({ directPermissions: ["p1"] }), permission }).change, "none");
  });

  test("a denial is reported: it still wins", () => {
    assert.match(planGrant({ mode: "grant", user: user({ deniedPermissions: ["p1"] }), permission }).warning, /denial wins/);
  });

  test("revoke removes only the direct grant and says when a role still gives it", () => {
    const plan = planGrant({ mode: "revoke", user: user({ directPermissions: ["p1"] }), permission, hasThroughRole: true });
    assert.equal(plan.change, "remove");
    assert.match(plan.warning, /still has .* through a role/);
    assert.match(planGrant({ mode: "revoke", user: user(), permission, hasThroughRole: true }).message, /through a role, which this script doesn't change/);
  });

  test("a switched-off permission isn't granted", () => {
    assert.equal(planGrant({ mode: "grant", user: user(), permission: { ...permission, isActive: false } }).change, "none");
  });
});

test("--list lines show how each user has it", () => {
  assert.deepEqual(
    describeHolders([
      { email: "b@x.com", direct: false, roles: ["hr"], isActive: false },
      { email: "a@x.com", name: "Asha", direct: true, roles: [], denied: true },
    ]),
    ["  a@x.com (Asha) — direct grant [denied: doesn't have it]", "  b@x.com — role hr [inactive user]"]
  );
});
