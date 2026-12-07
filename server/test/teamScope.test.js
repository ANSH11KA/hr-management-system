// Shared data scope (employees/services/teamScope.js): own / team / org
// from permissions, the reporting-tree walk and the "nobody acts on their
// own record" rule.
import { afterEach, describe, mock, test } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import {
  assertInScope,
  assertNotOwnRecord,
  getSubordinateIds,
  inScope,
  scopeFilter,
  scopeLevel,
  scopedEmployeeIds,
} from "../src/modules/employees/services/teamScope.js";
import Employee from "../src/modules/employees/models/Employee.js";
import { DEFAULT_ROLE_PERMISSIONS, PERMISSION_CODES } from "../src/modules/users/permissionDefaults.js";

const id = () => new mongoose.Types.ObjectId();

// Reporting tree: boss -> a, b; a -> c (exited); c -> d
const boss = id();
const a = id();
const b = id();
const c = id();
const d = id();
const PEOPLE = [
  { _id: a, manager: boss, employmentStatus: "active" },
  { _id: b, manager: boss, employmentStatus: "probation" },
  { _id: c, manager: a, employmentStatus: "exited" },
  { _id: d, manager: c, employmentStatus: "active" },
];

const stubTree = () => {
  const filters = [];
  mock.method(Employee, "find", (filter) => {
    filters.push(filter);
    const managers = filter.manager.$in.map(String);
    const statuses = filter.employmentStatus?.$in;
    const rows = PEOPLE.filter((p) => managers.includes(String(p.manager)) && (!statuses || statuses.includes(p.employmentStatus)));
    const q = { select: () => q, session: () => q, then: (res, rej) => Promise.resolve(rows).then(res, rej) };
    return q;
  });
  return filters;
};

describe("teamScope", () => {
  afterEach(() => mock.restoreAll());

  test("scope level from permissions", () => {
    const names = { org: "x.org.read", team: "x.team.read" };
    assert.equal(scopeLevel(["x.org.read", "x.team.read"], names), "org");
    assert.equal(scopeLevel(["x.team.read"], names), "team");
    assert.equal(scopeLevel(["x.read"], names), "own");
    assert.equal(scopeLevel([], {}), "own");
  });

  test("reports: active only by default, stopping at anyone inactive", async () => {
    stubTree();
    const ids = (await getSubordinateIds(boss)).map(String);
    assert.deepEqual(ids.sort(), [a, b].map(String).sort());
  });

  test("reports with includeInactive walk the whole tree", async () => {
    const filters = stubTree();
    const ids = (await getSubordinateIds(boss, { includeInactive: true })).map(String);
    assert.deepEqual(ids.sort(), [a, b, c, d].map(String).sort());
    assert.ok(filters.every((f) => !f.employmentStatus));
  });

  test("scoped employee ids: org everyone, team self plus reports, own self", async () => {
    stubTree();
    const me = { _id: boss };
    const names = { org: "x.org.read", team: "x.team.read" };

    assert.deepEqual(await scopedEmployeeIds({ permissions: ["x.org.read"], employee: me, ...names }), { level: "org", employeeIds: null });

    const team = await scopedEmployeeIds({ permissions: ["x.team.read"], employee: me, ...names });
    assert.equal(team.level, "team");
    assert.deepEqual(team.employeeIds.map(String).sort(), [boss, a, b].map(String).sort());

    const own = await scopedEmployeeIds({ permissions: [], employee: me, ...names });
    assert.deepEqual(own, { level: "own", employeeIds: [boss] });

    // An HR account without an employee profile and no org permission sees nothing.
    assert.deepEqual(await scopedEmployeeIds({ permissions: ["x.team.read"], employee: null, ...names }), { level: "team", employeeIds: [] });
  });

  test("in scope, filter and assert", () => {
    assert.equal(inScope(null, a), true);
    assert.equal(inScope([a, b], String(b)), true);
    assert.equal(inScope([a], b), false);
    assert.deepEqual(scopeFilter(null), {});
    assert.deepEqual(scopeFilter([a], "assignedTo"), { assignedTo: { $in: [a] } });
    assert.throws(() => assertInScope([a], b), (e) => e.status === 403);
    assert.doesNotThrow(() => assertInScope([a], a));
  });

  test("nobody acts on their own record", () => {
    assert.throws(() => assertNotOwnRecord(a, String(a)), (e) => e.status === 403 && /own record/.test(e.message));
    assert.throws(() => assertNotOwnRecord({ _id: a }, a), (e) => e.status === 403);
    assert.doesNotThrow(() => assertNotOwnRecord(a, b));
    assert.doesNotThrow(() => assertNotOwnRecord(null, a));
  });

  test("new scope permissions: HR gets org, managers team, employees own", () => {
    for (const code of ["task_assignment.team.read", "task_assignment.org.read", "help_request.org.read", "dar.org.read"]) {
      assert.ok(PERMISSION_CODES.includes(code), code);
    }
    const { hr, manager, employee } = DEFAULT_ROLE_PERMISSIONS;
    assert.ok(hr.includes("task_assignment.org.read") && hr.includes("dar.org.read") && hr.includes("help_request.org.read"));
    assert.ok(manager.includes("task_assignment.team.read") && manager.includes("dar.team.read"));
    assert.ok(!manager.includes("task_assignment.org.read") && !manager.includes("dar.org.read"));
    assert.ok(!employee.some((code) => code.endsWith(".team.read") || code.endsWith(".org.read")));
  });
});
