import { describe, test } from "node:test";
import assert from "node:assert/strict";

import AccessAudit from "../src/modules/users/models/AccessAudit.js";
import RoleAudit from "../src/modules/users/models/RoleAudit.js";
import {
  accessSnapshot,
  added,
  assertHolds,
  assertNotLastHolder,
  assertNotSelf,
  checkReason,
  effectiveCodes,
  explainAccess,
  removed,
  unknownCodes,
} from "../src/modules/users/services/accessRules.js";

const hr = { code: "hr", isActive: true, permissions: ["employee.read", "role.manage", "user.access.manage"], fixed: true };
const auditor = { code: "auditor", isActive: true, permissions: ["employee.read", "attendance.org.read"] };

describe("effective permissions and their sources", () => {
  test("roles + direct grants, a denial wins, an inactive role gives nothing", () => {
    const access = { roles: [hr, { ...auditor, isActive: false }], direct: ["salary.read"], denied: ["employee.read"] };
    assert.deepEqual(effectiveCodes(access), ["role.manage", "salary.read", "user.access.manage"]);
  });

  test("each permission lists where it comes from", () => {
    const rows = explainAccess({ roles: [hr, auditor], direct: ["employee.read", "salary.read"], denied: ["attendance.org.read"] });
    const by = Object.fromEntries(rows.map((r) => [r.code, r]));
    assert.deepEqual(by["employee.read"].sources, ["role:hr", "role:auditor", "direct"]);
    assert.equal(by["employee.read"].effective, true);
    assert.equal(by["attendance.org.read"].denied, true);
    assert.equal(by["attendance.org.read"].effective, false);
    assert.equal(by["salary.read"].sensitive, true);
  });

  test("snapshots are sorted codes", () => {
    assert.deepEqual(accessSnapshot({ roles: [hr, auditor], direct: ["b.x", "a.x"], denied: [] }), { roles: ["auditor", "hr"], directPermissions: ["a.x", "b.x"], deniedPermissions: [] });
    assert.deepEqual(added(["a"], ["a", "c", "b"]), ["b", "c"]);
    assert.deepEqual(removed(["a", "b"], ["b"]), ["a"]);
    assert.deepEqual(unknownCodes(["employee.read", "nope.x"]), ["nope.x"]);
  });
});

describe("safety rules", () => {
  test("nobody changes their own access", () => {
    assert.throws(() => assertNotSelf("u1", "u1"), (e) => e.statusCode === 403);
    assertNotSelf("u1", "u2");
  });

  test("nobody gives what they don't hold; scripts (null) are not limited", () => {
    assert.throws(
      () => assertHolds(["employee.read"], ["employee.read", "salary.read", "payroll.manage"]),
      (e) => e.statusCode === 403 && /payroll\.manage, salary\.read/.test(e.message)
    );
    assertHolds(["employee.read"], ["employee.read"]);
    assertHolds(null, ["salary.read"]);
  });

  test("sensitive changes need a reason of at least 5 characters", () => {
    assert.throws(() => checkReason(["employee.read", "salary.read"], " ok "), (e) => e.statusCode === 400 && Boolean(e.fields.reason));
    assert.deepEqual(checkReason(["salary.read"], "  Payroll cover for March  "), { reason: "Payroll cover for March", sensitive: ["salary.read"] });
    assert.deepEqual(checkReason(["employee.read"], ""), { reason: "", sensitive: [] });
    assert.throws(() => checkReason([], "x".repeat(501)), (e) => e.statusCode === 400);
  });

  test("the last role.manage holder can't lose it", () => {
    assert.throws(() => assertNotLastHolder(["a"], ["a"]), (e) => e.statusCode === 409);
    assert.throws(() => assertNotLastHolder(["a", "b"], ["a", "b"]), (e) => e.statusCode === 409);
    assertNotLastHolder(["a", "b"], ["a"]);
    assertNotLastHolder(["a"], []);
  });
});

describe("audit entries can't be changed or removed", () => {
  const appendOnly = /append-only/;
  for (const [label, Model] of [["AccessAudit", AccessAudit], ["RoleAudit", RoleAudit]]) {
    test(label, async () => {
      await assert.rejects(Model.updateOne({}, { $set: { reason: "x" } }), appendOnly);
      await assert.rejects(Model.updateMany({}, { $set: { reason: "x" } }), appendOnly);
      await assert.rejects(Model.findOneAndUpdate({}, { $set: { reason: "x" } }), appendOnly);
      await assert.rejects(Model.replaceOne({}, {}), appendOnly);
      await assert.rejects(Model.deleteOne({}), appendOnly);
      await assert.rejects(Model.deleteMany({}), appendOnly);
      await assert.rejects(Model.findOneAndDelete({}), appendOnly);
      await assert.rejects(Model.bulkWrite([{ deleteOne: { filter: {} } }]), appendOnly);
    });
  }

  test("an access entry records a script run with its account and database", () => {
    const entry = new AccessAudit({
      user: "64b000000000000000000001",
      action: "permission_granted",
      permission: "salary.read",
      sensitive: true,
      reason: "Payroll cover",
      before: { roles: ["hr"], directPermissions: [], deniedPermissions: [] },
      after: { roles: ["hr"], directPermissions: ["salary.read"], deniedPermissions: [] },
      via: "script",
      scriptAccount: "DELL",
      database: "hrms_dev",
    });
    assert.equal(entry.validateSync(), undefined);
    assert.equal(entry.performedBy, null);
    assert.throws(() => new AccessAudit({ user: "64b000000000000000000001", action: "x", via: "screen", nope: 1 }), /nope|strict/);
    assert.ok(new AccessAudit({ user: "64b000000000000000000001", action: "x", via: "screen", before: {}, after: {} }).validateSync().errors.action);
  });
});
