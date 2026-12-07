// Role-name checks moved to permissions: the login page, the manager
// picker, announcements and policies.
import { afterEach, describe, mock, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import bcrypt from "bcryptjs";
import mongoose from "mongoose";

import User from "../src/modules/users/models/User.js";
import Role from "../src/modules/users/models/Role.js";
import Permission from "../src/modules/users/models/Permission.js";
import Employee from "../src/modules/employees/models/Employee.js";
import Policy from "../src/modules/policies/models/Policy.js";
import { DEFAULT_ROLE_PERMISSIONS } from "../src/modules/users/permissionDefaults.js";
import { hasTeamLevel, loginPathFor, managerEligibility, usesManagerLogin } from "../src/modules/users/services/accessLevel.js";
import { listManagerOptions, managerDeps, validateManager } from "../src/modules/employees/services/employeeService.js";
import { login, managerLogin } from "../src/modules/auth/controllers/auth.js";
import { listPolicies, listPublishedPolicies } from "../src/modules/policies/controllers/policy.js";

const oid = () => new mongoose.Types.ObjectId();
const chain = (value) => {
  const q = {};
  for (const m of ["select", "populate", "sort", "skip", "limit", "lean", "session"]) q[m] = () => q;
  q.then = (resolve, reject) => Promise.resolve(value).then(resolve, reject);
  return q;
};
const run = async (handler, req) => {
  const out = { status: 200, body: undefined };
  const res = { status(code) { out.status = code; return res; }, json(body) { out.body = body; return res; } };
  await handler(req, res, (error) => { if (error) { out.status = error.statusCode || error.status || 500; out.body = { message: error.message }; } });
  return out;
};

afterEach(() => mock.restoreAll());

describe("access level from permissions", () => {
  test("the default roles: managers use the manager login, HR and employees the normal one", () => {
    assert.equal(loginPathFor(DEFAULT_ROLE_PERMISSIONS.manager), "/manager-login");
    assert.equal(loginPathFor(DEFAULT_ROLE_PERMISSIONS.hr), "/login");
    assert.equal(loginPathFor(DEFAULT_ROLE_PERMISSIONS.employee), "/login");
  });

  test("whatever the role name: a team grant means the manager login, organisation reach the normal one", () => {
    assert.equal(usesManagerLogin([...DEFAULT_ROLE_PERMISSIONS.employee, "leave.team.read"]), true);
    assert.equal(usesManagerLogin([...DEFAULT_ROLE_PERMISSIONS.manager, "attendance.org.read"]), false);
    assert.equal(hasTeamLevel(DEFAULT_ROLE_PERMISSIONS.employee), false);
  });

  test("manager eligibility: active employee, active login, a team-level permission", () => {
    const employee = { employmentStatus: "active" };
    const user = { isActive: true };
    assert.equal(managerEligibility({ employee, user, codes: ["dar.team.read"] }).ok, true);
    assert.equal(managerEligibility({ employee: { employmentStatus: "probation" }, user, codes: ["dar.team.read"] }).ok, true);
    assert.equal(managerEligibility({ employee, user, codes: DEFAULT_ROLE_PERMISSIONS.employee }).ok, false);
    assert.equal(managerEligibility({ employee: { employmentStatus: "terminated" }, user, codes: ["dar.team.read"] }).ok, false);
    assert.equal(managerEligibility({ employee, user: { isActive: false }, codes: ["dar.team.read"] }).ok, false);
    assert.equal(managerEligibility({ employee, user: null, codes: ["dar.team.read"] }).ok, false);
  });
});

describe("the manager picker", () => {
  const candidate = (role, status = "active") => ({ _id: oid(), employmentStatus: status, manager: null, user: { _id: oid(), role, isActive: true } });

  test("any active employee with a team-level permission is accepted, not only the manager role", async () => {
    const teamLead = candidate("employee");
    mock.method(Employee, "findById", () => chain(teamLead));
    mock.method(managerDeps, "permissionCodes", async () => [...DEFAULT_ROLE_PERMISSIONS.employee, "leave.team.read"]);
    assert.equal(await validateManager(oid(), teamLead._id), null);
  });

  test("a manager-role user without team permissions, or someone who left, is refused", async () => {
    const denied = candidate("manager");
    mock.method(Employee, "findById", () => chain(denied));
    mock.method(managerDeps, "permissionCodes", async () => DEFAULT_ROLE_PERMISSIONS.employee);
    assert.match(await validateManager(oid(), denied._id), /team-level permission/);

    const left = candidate("manager", "terminated");
    mock.method(Employee, "findById", () => chain(left));
    mock.method(managerDeps, "permissionCodes", async () => DEFAULT_ROLE_PERMISSIONS.manager);
    assert.match(await validateManager(oid(), left._id), /can't be a manager/);
  });

  test("the options list holds only eligible employees, without access details", async () => {
    const lead = candidate("employee");
    const plain = candidate("employee");
    plain.user.directPermissions = [];
    lead.user.directPermissions = [oid()];
    mock.method(Employee, "find", () => chain([lead, plain]));
    mock.method(managerDeps, "permissionCodes", async (user) => (user.directPermissions.length ? ["task_assignment.team.read"] : DEFAULT_ROLE_PERMISSIONS.employee));
    const options = await listManagerOptions();
    assert.deepEqual(options.map((o) => String(o._id)), [String(lead._id)]);
    assert.equal(options[0].user.role, undefined);
    assert.equal(options[0].user.directPermissions, undefined);
  });
});

describe("the login page follows permissions", () => {
  const password = "Correct-horse-1";
  const hash = bcrypt.hashSync(password, 4);
  const stubUser = (fields, directCodes = []) => {
    const user = { _id: oid(), name: "U", email: "u@example.com", isActive: true, roles: [], deniedPermissions: [], passwordHash: hash, ...fields };
    const direct = directCodes.map((code) => ({ _id: oid(), code }));
    user.directPermissions = direct.map((p) => p._id);
    mock.method(User, "findOne", () => chain(user));
    mock.method(User, "findById", () => chain(user));
    mock.method(Role, "aggregate", async () => []);
    mock.method(Permission, "find", () => chain(direct));
    mock.method(Employee, "exists", async () => ({ _id: oid() }));
    mock.method(Employee, "findOne", async () => ({ _id: oid() }));
    return user;
  };
  process.env.JWT_SECRET ||= "test-secret-for-login";
  const body = { email: "u@example.com", password };

  test("an employee-role user granted a team permission uses the manager login", async () => {
    stubUser({ role: "employee" }, ["leave.team.read"]);
    assert.equal((await run(login, { body })).status, 403);
    const ok = await run(managerLogin, { body });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.user.loginPath, "/manager-login");
  });

  test("HR and plain employees use the normal login; the manager login refuses them", async () => {
    stubUser({ role: "hr" });
    const hr = await run(login, { body });
    assert.equal(hr.status, 200);
    assert.equal(hr.body.user.loginPath, "/login");
    assert.equal((await run(managerLogin, { body })).status, 403);

    stubUser({ role: "employee" });
    assert.equal((await run(login, { body })).status, 200);
  });
});

describe("announcements and policies", () => {
  test("routes use announcement.* / policy.* permissions, no role names", () => {
    const routes = fs.readFileSync(new URL("../src/routes/index.js", import.meta.url), "utf8");
    const block = routes.slice(routes.indexOf("// HR ANNOUNCEMENTS"), routes.indexOf("// PERFORMANCE MANAGEMENT"));
    assert.doesNotMatch(block, /\badmin,|authorize\(|managerOrEmployee|requireManagerProfile/);
    assert.match(block, /requirePermission\("announcement\.read"\)/);
    assert.match(block, /requirePermission\("policy\.read"\)/);
    for (const file of ["../src/modules/announcements/controllers/announcement.js", "../src/modules/policies/controllers/policy.js"]) {
      assert.doesNotMatch(fs.readFileSync(new URL(file, import.meta.url), "utf8"), /\.role\s*===/);
    }
  });

  test("drafts only with policy.manage; the published list never has them", async () => {
    const filters = [];
    mock.method(Policy, "find", (filter) => { filters.push(filter); return chain([]); });
    await run(listPolicies, { permissions: ["policy.manage", "policy.read"] });
    assert.deepEqual(filters.at(-1), {});
    await run(listPublishedPolicies, { permissions: ["policy.manage", "policy.read"] });
    assert.equal(filters.at(-1).status, "Published");
    await run(listPolicies, { permissions: ["policy.read"] });
    assert.equal(filters.at(-1).status, "Published");
  });
});
