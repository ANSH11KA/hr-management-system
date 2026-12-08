import { afterEach, beforeEach, describe, test, mock } from "node:test";
import assert from "node:assert/strict";

import { makeStore } from "./helpers/fakeAccessStore.js";
import { DEFAULT_ROLE_PERMISSIONS } from "../src/modules/users/permissionDefaults.js";
import { copyRole, createRole, getRole, listRoles, setRoleActive, updateRole } from "../src/modules/users/services/roleService.js";

let s;
let hr;
let hrUser;
let actor;
const HR_CODES = [...DEFAULT_ROLE_PERMISSIONS.hr];

beforeEach(() => {
  s = makeStore();
  hr = s.addRole("hr", HR_CODES, { name: "HR", isSystem: true });
  s.addRole("employee", DEFAULT_ROLE_PERMISSIONS.employee, { name: "Employee", isSystem: true });
  hrUser = s.addUser("hr1@x.com", { role: "hr", roles: [hr._id] });
  actor = { ...hrUser, permissions: HR_CODES };
  s.holders["role.manage"] = [hrUser._id];
  s.holders["user.access.manage"] = [hrUser._id];
});
afterEach(() => mock.restoreAll());

const sameError = (status, pattern) => (e) => e.statusCode === status && (!pattern || pattern.test(e.message));

describe("creating and copying roles", () => {
  test("a custom role is created with its permissions and audited", async () => {
    const out = await createRole({ name: "Auditor", permissions: ["employee.read", "attendance.org.read"] }, actor);
    assert.equal(out.role.code, "auditor");
    assert.deepEqual(out.role.permissions.sort(), ["attendance.org.read", "employee.read"]);
    assert.equal(s.roleAudits.length, 1);
    assert.equal(s.roleAudits[0].action, "created");
    assert.equal(s.roleAudits[0].before, null);
    assert.equal(String(s.roleAudits[0].performedBy), String(hrUser._id));
    assert.equal(s.notified.length, 0);
  });

  test("system role codes are reserved, unknown permissions refused", async () => {
    await assert.rejects(createRole({ name: "My HR", code: "hr", permissions: [] }, actor), sameError(409, /system role code/));
    await assert.rejects(createRole({ name: "Xray", permissions: ["nope.read"] }, actor), sameError(400, /Unknown/));
    await assert.rejects(createRole({ name: "", permissions: [] }, actor), sameError(400));
  });

  test("nobody puts into a role what they don't hold", async () => {
    await assert.rejects(createRole({ name: "Payroll team", permissions: ["payroll.manage"] }, actor), sameError(403, /payroll\.manage/));
  });

  test("a sensitive permission needs a reason and tells the other access managers", async () => {
    const other = s.addUser("hr2@x.com", { role: "hr", roles: [hr._id] });
    s.holders["user.access.manage"] = [hrUser._id, other._id];
    const rich = { ...actor, permissions: [...HR_CODES, "salary.read"] };
    await assert.rejects(createRole({ name: "Payroll viewers", permissions: ["salary.read"] }, rich), sameError(400, /reason/));
    await createRole({ name: "Payroll viewers", permissions: ["salary.read"], reason: "Finance audit team" }, rich);
    assert.equal(s.roleAudits.at(-1).sensitive, true);
    assert.equal(s.roleAudits.at(-1).reason, "Finance audit team");
    assert.deepEqual(s.notified.map((n) => String(n.recipient)), [String(other._id)]);
    assert.equal(s.notified[0].type, "ACCESS_SENSITIVE_CHANGE");
    assert.match(s.notified[0].message, /salary\.read.*Finance audit team/);
  });

  test("copying a system role gives a custom role with the same permissions", async () => {
    const out = await copyRole(hr._id, { name: "HR without payroll" }, actor);
    assert.equal(out.role.isSystem, false);
    assert.deepEqual(out.role.permissions.sort(), [...HR_CODES].sort());
    assert.equal(s.roleAudits.at(-1).copiedFrom, "hr");
  });
});

describe("changing roles", () => {
  test("system roles are read-only", async () => {
    await assert.rejects(updateRole(hr._id, { name: "People" }, { ...actor, roles: [], role: "manager" }), sameError(403, /system role/));
    await assert.rejects(setRoleActive(hr._id, false, { confirmUsers: 1 }, actor), sameError(403, /system role/));
  });

  test("permissions change with a before/after audit", async () => {
    const { role } = await createRole({ name: "Auditor", permissions: ["employee.read"] }, actor);
    await updateRole(role._id, { permissions: ["employee.read", "leave.org.read"] }, actor);
    const entry = s.roleAudits.at(-1);
    assert.equal(entry.action, "updated");
    assert.deepEqual(entry.before.permissions, ["employee.read"]);
    assert.deepEqual(entry.after.permissions, ["employee.read", "leave.org.read"]);
  });

  test("nobody changes a role they hold", async () => {
    const { role } = await createRole({ name: "Auditor", permissions: ["employee.read"] }, actor);
    const holder = { ...actor, roles: [...actor.roles, role._id] };
    await assert.rejects(updateRole(role._id, { permissions: [] }, holder), sameError(403, /hold this role/));
  });

  test("removing role.manage from the last holder's role is refused", async () => {
    const { role } = await createRole({ name: "Role admins", permissions: ["role.manage", "role.read"] }, actor);
    const admin = s.addUser("admin@x.com", { role: "employee", roles: [s.roles.find((r) => r.code === "employee")._id, role._id] });
    s.holders["role.manage"] = [admin._id];
    await assert.rejects(updateRole(role._id, { permissions: ["role.read"] }, actor), sameError(409, /nobody able to manage roles/));
    s.holders["role.manage"] = [admin._id, hrUser._id];
    await updateRole(role._id, { permissions: ["role.read"] }, actor);
  });

  test("deactivating needs the confirmed user count; reactivating checks what you hold", async () => {
    const { role } = await createRole({ name: "Auditor", permissions: ["employee.read"] }, actor);
    s.addUser("a@x.com", { roles: [role._id] });
    s.addUser("b@x.com", { roles: [role._id], isActive: false });
    await assert.rejects(setRoleActive(role._id, false, {}, actor), (e) => e.statusCode === 409 && e.fields.confirmUsers === "1");
    const out = await setRoleActive(role._id, false, { confirmUsers: 1 }, actor);
    assert.equal(out.role.isActive, false);
    assert.equal(s.roleAudits.at(-1).action, "deactivated");
    await assert.rejects(setRoleActive(role._id, true, {}, { ...actor, permissions: [] }), sameError(403));
    assert.equal((await setRoleActive(role._id, true, {}, actor)).role.isActive, true);
  });

  test("the list counts active users per role", async () => {
    s.addUser("e1@x.com", { role: "employee" });
    const { roles } = await listRoles();
    const by = Object.fromEntries(roles.map((r) => [r.code, r]));
    assert.equal(by.hr.users, 1);
    assert.equal(by.employee.users, 1);
    assert.equal((await getRole(hr._id)).holders[0].fixed, true);
  });
});
