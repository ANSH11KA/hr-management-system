import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { DEFAULT_ROLE_PERMISSIONS, NOT_GRANTED_BY_DEFAULT, PERMISSION_CODES, PERMISSION_DEFINITIONS } from "../src/modules/users/permissionDefaults.js";
import { MODULE_LABELS, PERMISSION_DESCRIPTIONS, SENSITIVE_PERMISSIONS, catalogueGroups, isSensitive } from "../src/modules/users/permissionCatalogue.js";

describe("Permission catalogue for the screens", () => {
  test("every permission has a plain description, and no description is for an unknown code", () => {
    const missing = PERMISSION_CODES.filter((code) => !String(PERMISSION_DESCRIPTIONS[code] || "").trim());
    assert.deepEqual(missing, []);
    assert.deepEqual(Object.keys(PERMISSION_DESCRIPTIONS).filter((code) => !PERMISSION_CODES.includes(code)), []);
  });

  test("every module has a label", () => {
    const modules = [...new Set(PERMISSION_DEFINITIONS.map((d) => d[2]))];
    assert.deepEqual(modules.filter((m) => !MODULE_LABELS[m]), []);
  });

  test("the sensitive list is exactly the agreed codes, all in the catalogue", () => {
    assert.deepEqual([...SENSITIVE_PERMISSIONS].sort(), [
      "dsc.secret.read",
      "organization.company.approve",
      "payroll.approve",
      "payroll.manage",
      "performance.review.finalise",
      "salary.manage",
      "salary.read",
    ]);
    assert.ok(SENSITIVE_PERMISSIONS.every((code) => PERMISSION_CODES.includes(code)));
    assert.equal(isSensitive("payroll.own.read"), false);
    assert.equal(isSensitive("payslip.own.read"), false);
    // Nothing sensitive is on a default role.
    for (const [role, codes] of Object.entries(DEFAULT_ROLE_PERMISSIONS)) assert.deepEqual(codes.filter(isSensitive), [], role);
    assert.ok(SENSITIVE_PERMISSIONS.every((code) => NOT_GRANTED_BY_DEFAULT.includes(code)));
  });

  test("groups keep catalogue order and cover every permission once", () => {
    const groups = catalogueGroups();
    const codes = groups.flatMap((g) => g.permissions.map((p) => p.code));
    const modules = [...new Set(PERMISSION_DEFINITIONS.map((d) => d[2]))];
    assert.deepEqual(groups.map((g) => g.module), modules);
    assert.deepEqual(codes, modules.flatMap((m) => PERMISSION_DEFINITIONS.filter((d) => d[2] === m).map((d) => d[1])));
    assert.equal(codes.length, PERMISSION_CODES.length);
    assert.equal(new Set(codes).size, codes.length);
    const payroll = groups.find((g) => g.module === "payroll");
    assert.equal(payroll.label, "Payroll");
    assert.equal(payroll.permissions.find((p) => p.code === "payroll.approve").sensitive, true);
  });

  test("init:permissions writes descriptions and touches only the three system roles", () => {
    const src = readFileSync(new URL("../src/scripts/initializePermissions.js", import.meta.url), "utf8");
    assert.match(src, /description: PERMISSION_DESCRIPTIONS\[code\]/);
    // Roles are upserted by code from DEFAULT_ROLE_PERMISSIONS only.
    assert.match(src, /for \(const \[code, permissionCodes\] of Object\.entries\(rolePermissionCodes\)\)/);
    assert.deepEqual(Object.keys(DEFAULT_ROLE_PERMISSIONS).sort(), ["employee", "hr", "manager"]);
    assert.doesNotMatch(src, /Role\.(updateMany|deleteMany|deleteOne|bulkWrite)/);
  });
});
