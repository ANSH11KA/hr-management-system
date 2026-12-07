import { afterEach, beforeEach, describe, test, mock } from "node:test";
import assert from "node:assert/strict";

import { makeStore } from "./helpers/fakeAccessStore.js";
import { DEFAULT_ROLE_PERMISSIONS } from "../src/modules/users/permissionDefaults.js";
import { applyAccessChange, assertCanDeactivateUser, getUserAccess } from "../src/modules/users/services/userAccessService.js";

let s;
let hr;
let auditor;
let admin;
let emp;
let screen;
const HR_CODES = [...DEFAULT_ROLE_PERMISSIONS.hr];

beforeEach(() => {
  s = makeStore();
  hr = s.addRole("hr", HR_CODES, { name: "HR", isSystem: true });
  const employeeRole = s.addRole("employee", DEFAULT_ROLE_PERMISSIONS.employee, { name: "Employee", isSystem: true });
  auditor = s.addRole("auditor", ["employee.read", "attendance.org.read"], { name: "Auditor" });
  admin = s.addUser("admin@x.com", { role: "hr", roles: [hr._id] });
  emp = s.addUser("emp@x.com", { role: "employee", roles: [employeeRole._id] });
  s.holders["role.manage"] = [admin._id];
  s.holders["user.access.manage"] = [admin._id];
  screen = { via: "screen", user: admin, permissions: HR_CODES };
});
afterEach(() => mock.restoreAll());

const status = (code, pattern) => (e) => e.statusCode === code && (!pattern || pattern.test(e.message));
const change = (body, by = screen) => applyAccessChange({ userId: emp._id, ...body }, by);

describe("the user access view", () => {
  test("shows roles (account type fixed), grants, denials and where each permission comes from", async () => {
    s.users.find((u) => u.email === "emp@x.com").directPermissions.push(s.permId("leave.org.read"));
    s.users.find((u) => u.email === "emp@x.com").deniedPermissions.push(s.permId("attendance.lunch"));
    const view = await getUserAccess(emp._id);
    assert.equal(view.roles.find((r) => r.code === "employee").fixed, true);
    assert.deepEqual(view.direct, ["leave.org.read"]);
    const lunch = view.permissions.find((p) => p.code === "attendance.lunch");
    assert.deepEqual(lunch.sources, ["role:employee"]);
    assert.equal(lunch.denied, true);
    assert.equal(lunch.effective, false);
  });
});

describe("changing a user's access", () => {
  test("assigning a role is audited with before and after", async () => {
    const out = await change({ action: "role_assigned", roleId: auditor._id });
    assert.deepEqual(out.gained, ["attendance.org.read", "employee.read"]);
    const entry = s.accessAudits.at(-1);
    assert.equal(entry.action, "role_assigned");
    assert.equal(entry.roleCode, "auditor");
    assert.deepEqual(entry.before.roles, ["employee"]);
    assert.deepEqual(entry.after.roles, ["auditor", "employee"]);
    assert.equal(entry.via, "screen");
    assert.equal(String(entry.performedBy), String(admin._id));
  });

  test("the account-type role can't be removed; an assigned one can", async () => {
    await assert.rejects(change({ action: "role_removed", roleCode: "employee" }), status(409, /account type/));
    await change({ action: "role_assigned", roleId: auditor._id });
    const out = await change({ action: "role_removed", roleId: auditor._id });
    assert.deepEqual(out.lost, ["attendance.org.read", "employee.read"]);
  });

  test("grant, deny and remove single permissions; a denial wins", async () => {
    await change({ action: "permission_granted", permission: "leave.org.read" });
    let view = await getUserAccess(emp._id);
    assert.equal(view.permissions.find((p) => p.code === "leave.org.read").effective, true);
    await change({ action: "permission_denied", permission: "attendance.lunch" });
    view = await getUserAccess(emp._id);
    assert.equal(view.permissions.find((p) => p.code === "attendance.lunch").effective, false);
    await change({ action: "denial_removed", permission: "attendance.lunch" });
    await change({ action: "grant_removed", permission: "leave.org.read" });
    assert.deepEqual(s.accessAudits.map((e) => e.action), ["permission_granted", "permission_denied", "denial_removed", "grant_removed"]);
    await assert.rejects(change({ action: "grant_removed", permission: "leave.org.read" }), status(409, /no direct grant/));
  });

  test("a grant leaves an existing denial in place (the denial wins)", async () => {
    await change({ action: "permission_denied", permission: "leave.org.read" });
    await change({ action: "permission_granted", permission: "leave.org.read" });
    const row = (await getUserAccess(emp._id)).permissions.find((p) => p.code === "leave.org.read");
    assert.deepEqual([row.sources, row.denied, row.effective], [["direct"], true, false]);
  });

  test("nobody changes their own access", async () => {
    await assert.rejects(applyAccessChange({ userId: admin._id, action: "permission_granted", permission: "leave.org.read" }, screen), status(403, /own/));
  });

  test("nobody gives what they don't hold (grants, roles, removed denials)", async () => {
    const limited = { ...screen, permissions: ["user.access.manage", "employee.read"] };
    await assert.rejects(change({ action: "permission_granted", permission: "leave.org.read" }, limited), status(403, /leave\.org\.read/));
    await assert.rejects(change({ action: "role_assigned", roleId: auditor._id }, limited), status(403, /attendance\.org\.read/));
    // Taking away is always allowed.
    await change({ action: "permission_denied", permission: "attendance.lunch" }, limited);
    await assert.rejects(change({ action: "denial_removed", permission: "attendance.lunch" }, limited), status(403));
  });

  test("sensitive permissions need a reason and notify the other access managers", async () => {
    const other = s.addUser("hr2@x.com", { role: "hr", roles: [hr._id] });
    s.holders["user.access.manage"] = [admin._id, other._id];
    const rich = { ...screen, permissions: [...HR_CODES, "salary.read"] };
    await assert.rejects(change({ action: "permission_granted", permission: "salary.read" }, rich), status(400, /reason/));
    await change({ action: "permission_granted", permission: "salary.read", reason: "Covers payroll in March" }, rich);
    assert.equal(s.accessAudits.at(-1).sensitive, true);
    assert.deepEqual(s.notified.map((n) => String(n.recipient)), [String(other._id)]);
    // Denying a sensitive permission needs one too.
    await assert.rejects(change({ action: "permission_denied", permission: "salary.read" }), status(400, /reason/));
  });

  test("the last role.manage holder can't lose it, by role removal or denial", async () => {
    const roleAdmins = s.addRole("role_admins", ["role.manage", "role.read"], { name: "Role admins" });
    s.users.find((u) => u.email === "emp@x.com").roles.push(roleAdmins._id);
    s.holders["role.manage"] = [emp._id];
    await assert.rejects(change({ action: "role_removed", roleId: roleAdmins._id }), status(409, /nobody able to manage roles/));
    await assert.rejects(change({ action: "permission_denied", permission: "role.manage" }), status(409));
    await assert.rejects(assertCanDeactivateUser(emp._id), status(409));
    s.holders["role.manage"] = [emp._id, admin._id];
    await change({ action: "permission_denied", permission: "role.manage" });
    await assertCanDeactivateUser(emp._id);
  });

  test("a script change records the account and database, without a user", async () => {
    await applyAccessChange({ email: "emp@x.com", action: "permission_granted", permission: "salary.read", reason: "Payroll cover" }, { via: "script", scriptAccount: "DELL", database: "hrms_dev" });
    const entry = s.accessAudits.at(-1);
    assert.equal(entry.via, "script");
    assert.equal(entry.performedBy, null);
    assert.equal(entry.scriptAccount, "DELL");
    assert.equal(entry.database, "hrms_dev");
    assert.match(s.notified[0].message, /A script \(DELL, hrms_dev\) granted salary\.read for emp@x\.com/);
  });
});
