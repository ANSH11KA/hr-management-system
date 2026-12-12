import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { accessLabel, userRoles } from "./accountRoles.js";
import { can, canAny, scopeOf, SCOPES } from "./access.js";

describe("accountRoles: the label shown for a person's access", () => {
  it("roles: account type or an active role given on User access", () => {
    assert.deepEqual(userRoles({ role: "manager", roles: ["manager"] }), ["manager"]);
    assert.deepEqual(userRoles({ role: "employee", roles: ["employee", "hr"] }), ["employee", "hr"]);
    assert.deepEqual(userRoles(null), []);
  });

  it("HR over Manager over a custom role over Employee", () => {
    assert.equal(accessLabel({ role: "hr", roles: ["hr"] }), "HR");
    assert.equal(accessLabel({ role: "employee", roles: ["employee", "hr"] }), "HR");
    assert.equal(accessLabel({ role: "employee", roles: ["employee", "manager"] }), "Manager");
    assert.equal(accessLabel({ role: "manager", roles: ["manager", "hr"] }), "HR");
    assert.equal(accessLabel({ role: "employee", roles: ["employee"] }), "Employee");
    assert.equal(accessLabel(undefined), "Employee");
  });

  it("a custom role shows its name; with several, the first one given", () => {
    const roleList = [
      { code: "employee", name: "Employee" },
      { code: "director_k3pc", name: "Director" },
      { code: "auditor_x", name: "Auditor" },
    ];
    assert.equal(accessLabel({ role: "employee", roles: ["employee", "director_k3pc", "auditor_x"], roleList }), "Director");
    assert.equal(accessLabel({ role: "employee", roles: ["employee", "manager", "director_k3pc"], roleList }), "Manager");
  });
});

describe("access: views from permissions", () => {
  const hr = { permissions: ["attendance.org.read", "attendance.team.read", "attendance.own.read"] };
  const manager = { permissions: ["attendance.team.read", "attendance.own.read"] };
  const employee = { permissions: ["attendance.own.read"] };
  it("organisation over team over own", () => {
    assert.equal(scopeOf(hr, SCOPES.attendance), "org");
    assert.equal(scopeOf(manager, SCOPES.attendance), "team");
    assert.equal(scopeOf(employee, SCOPES.attendance), "own");
    assert.equal(scopeOf({ permissions: [] }, SCOPES.attendance), "");
    assert.equal(scopeOf({ permissions: [] }, SCOPES.employees), "own", "no own permission named");
  });
  it("can / canAny", () => {
    assert.equal(can(hr, "attendance.org.read"), true);
    assert.equal(can(null, "x"), false);
    assert.equal(canAny(manager, ["x", "attendance.team.read"]), true);
  });
});
