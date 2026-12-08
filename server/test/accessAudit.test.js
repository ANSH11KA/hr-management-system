import { afterEach, describe, test, mock } from "node:test";
import assert from "node:assert/strict";

import RoleAudit from "../src/modules/users/models/RoleAudit.js";
import AccessAudit from "../src/modules/users/models/AccessAudit.js";
import { auditCsv, auditFilters, auditRow, listAudit, mergeRows } from "../src/modules/users/services/accessAuditService.js";

const USER = "64b000000000000000000001";
afterEach(() => mock.restoreAll());

describe("audit filters", () => {
  test("dates are IST days; to is inclusive", () => {
    const f = auditFilters({ from: "2026-12-01", to: "2026-12-01" });
    assert.equal(f.role.performedAt.$gte.toISOString(), "2026-11-30T18:30:00.000Z");
    assert.equal(f.access.performedAt.$lt.toISOString(), "2026-12-01T18:30:00.000Z");
  });

  test("a user filter or a script actor means access entries only", () => {
    assert.equal(auditFilters({ user: USER }).role, null);
    const s = auditFilters({ actor: "script" });
    assert.equal(s.role, null);
    assert.equal(s.access.via, "script");
  });

  test("the action picks the kind; a permission matches either side of a role change", () => {
    assert.equal(auditFilters({ action: "deactivated" }).access, null);
    assert.equal(auditFilters({ action: "permission_denied" }).role, null);
    const p = auditFilters({ permission: "salary.read" });
    assert.deepEqual(p.role.$or, [{ "before.permissions": "salary.read" }, { "after.permissions": "salary.read" }]);
    assert.equal(p.access.permission, "salary.read");
  });

  test("bad filters are refused per field", () => {
    assert.throws(
      () => auditFilters({ from: "1/12/2026", actor: "x", permission: "nope.x", action: "zap", kind: "all" }),
      (e) => e.statusCode === 400 && ["from", "actor", "permission", "action", "kind"].every((k) => e.fields[k])
    );
    assert.throws(() => auditFilters({ from: "2026-12-05", to: "2026-12-01" }), (e) => Boolean(e.fields.to));
  });
});

const roleEntry = { _id: "r1", roleCode: "auditor", action: "updated", performedAt: new Date("2026-12-02T10:00:00Z"), performedBy: { name: "Asha", email: "asha@x.com" }, before: { permissions: ["a.x", "b.x"] }, after: { permissions: ["b.x", "c.x"] }, reason: "", sensitive: false };
const accessEntry = {
  _id: "a1",
  user: USER,
  userEmail: "emp@x.com",
  action: "permission_granted",
  permission: "salary.read",
  performedAt: new Date("2026-12-03T10:00:00Z"),
  via: "script",
  scriptAccount: "DELL",
  database: "hrms_dev",
  before: { roles: ["employee"], directPermissions: [], deniedPermissions: [] },
  after: { roles: ["employee"], directPermissions: ["salary.read"], deniedPermissions: [] },
  reason: "Payroll cover",
  sensitive: true,
};

describe("audit rows", () => {
  test("role changes show what was added and removed", () => {
    const row = auditRow(roleEntry, "role");
    assert.deepEqual([row.added, row.removed, row.actor.label, row.target], [["c.x"], ["a.x"], "Asha", "auditor"]);
    assert.deepEqual(auditRow({ ...roleEntry, before: null, action: "created" }, "role").added, ["b.x", "c.x"]);
  });

  test("access changes name the script run, and merge newest first", () => {
    const row = auditRow(accessEntry, "access");
    assert.equal(row.actor.label, "Script (DELL, hrms_dev)");
    assert.deepEqual(row.added, ["salary.read"]);
    const merged = mergeRows([auditRow(roleEntry, "role")], [row]);
    assert.deepEqual(merged.map((r) => r._id), ["a1", "r1"]);
    const csv = auditCsv(merged);
    assert.equal(csv.rows[0][3], "Script (DELL, hrms_dev)");
    assert.equal(csv.rows[0][11], "Payroll cover");
    assert.equal(csv.header.length, csv.rows[0].length);
  });

  test("listAudit reads both collections and pages the merged list", async () => {
    const chain = (rows) => ({ sort: () => ({ limit: () => ({ populate: () => ({ lean: async () => rows }) }) }) });
    mock.method(RoleAudit, "find", () => chain([roleEntry]));
    mock.method(AccessAudit, "find", () => chain([accessEntry]));
    mock.method(RoleAudit, "countDocuments", async () => 1);
    mock.method(AccessAudit, "countDocuments", async () => 1);
    const out = await listAudit({ limit: 1, page: 2 });
    assert.equal(out.total, 2);
    assert.equal(out.pages, 2);
    assert.deepEqual(out.items.map((r) => r._id), ["r1"]);
  });
});
