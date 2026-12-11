import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { accessLabel, accessLevel, hasRole, userRoles } from "./accountRoles.js";

describe("accountRoles: the server's authorize() rule", () => {
  it("account type or an active role given on User access", () => {
    const promotedHr = { role: "employee", roles: ["employee", "hr"] };
    assert.equal(hasRole(promotedHr, "hr"), true);
    assert.equal(hasRole({ role: "hr", roles: [] }, "hr"), true);
    assert.equal(hasRole({ role: "employee", roles: ["employee"] }, "hr"), false);
    assert.deepEqual(userRoles({ role: "manager", roles: ["manager"] }), ["manager"]);
    assert.deepEqual(userRoles(null), []);
  });

  it("one view: hr over manager over employee", () => {
    assert.equal(accessLevel({ role: "employee", roles: ["employee", "hr"] }), "hr");
    assert.equal(accessLevel({ role: "employee", roles: ["employee", "manager"] }), "manager");
    assert.equal(accessLevel({ role: "manager", roles: ["manager", "hr"] }), "hr");
    assert.equal(accessLevel({ role: "employee", roles: ["employee"] }), "employee");
    assert.equal(accessLevel(undefined), "employee");
  });

  it("labels a promoted HR as HR", () => {
    assert.equal(accessLabel({ role: "employee", roles: ["employee", "hr"] }), "HR");
    assert.equal(accessLabel({ role: "employee", roles: ["employee", "manager"] }), "Manager");
  });
});
