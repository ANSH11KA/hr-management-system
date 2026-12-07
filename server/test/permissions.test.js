// Routes moved from role checks to permissions keep each default role's
// access; the catalogue is consistent; a legacy role without a Role
// document falls back to its defaults. No database access.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

import {
  DEFAULT_ROLE_PERMISSIONS,
  NOT_FOR_HR,
  OWN_ATTENDANCE_AND_LEAVE,
  NOT_GRANTED_BY_DEFAULT,
  PERMISSION_CODES,
} from "../src/modules/users/permissionDefaults.js";
import { legacyRoleDefaults } from "../src/modules/users/services/permissionService.js";

const ROLES = ["hr", "manager", "employee"];

// Default roles that pass a permission check (any of the codes).
const rolesWith = (...codes) => ROLES.filter((role) => codes.some((code) => DEFAULT_ROLE_PERMISSIONS[role].includes(code)));

// Each moved route: its permission(s) and the roles its old check let in
// (authorize(...) or, for protect-only routes, everyone).
const MOVED_ROUTES = [
  ["POST /employees", ["employee.create"], ["hr"]],
  ["PUT /employees/:id", ["employee.update"], ["hr"]],
  ["GET /employees", ["employee.read"], ["hr", "manager"]],
  ["GET /employees/:id/profile-picture", ["employee.profile.read"], ROLES],
  ["GET /employees/:id/documents/:documentId", ["employee.documents.read"], ["hr"]],
  ["GET /employees/:id", ["employee.profile.read"], ROLES],
  ["PATCH /employees/:id/deactivate", ["employee.deactivate"], ["hr"]],
  ["GET|POST /employees/:id/lifecycle", ["employee.lifecycle.manage"], ["hr"]],
  // Own attendance: HR users are employees too (like own leave).
  ["POST /attendance/check-in", ["attendance.check_in"], ROLES],
  ["POST /attendance/check-out", ["attendance.check_out"], ROLES],
  ["GET /attendance/me", ["attendance.own.read"], ROLES],
  ["GET /attendance", ["attendance.org.read", "attendance.team.read"], ["hr", "manager"]],
  ["POST /attendance/lunch-out|lunch-in", ["attendance.lunch"], ROLES],
  ["GET /holidays", ["holiday.read"], ROLES],
  ["POST|PUT|DELETE /holidays", ["holiday.manage"], ["hr"]],
  ["/shifts", ["shift.manage"], ["hr"]],
  // Own leave: HR users are employees too (added for HR in step 8).
  ["POST /leaves, GET /leaves/preview", ["leave.apply"], ROLES],
  ["GET /leaves/me, GET /leave-balances/me", ["leave.own.read"], ROLES],
  ["PATCH /leaves/:id/cancel", ["leave.cancel"], ROLES],
  ["GET /leaves, GET /leave-balances(/:id/ledger)", ["leave.org.read", "leave.team.read"], ["hr", "manager"]],
  ["PATCH /leaves/:id/approve|reject", ["leave.review"], ["hr", "manager"]],
  ["PATCH /leaves/:id/override", ["leave.override"], ["hr"]],
  ["PUT /leave-types/:code, /leave-policy/*", ["leave.policy.manage"], ["hr"]],
  ["POST /leave-balances/:id/adjust", ["leave.balance.adjust"], ["hr"]],
];

describe("moved routes keep each default role's access", () => {
  for (const [route, codes, before] of MOVED_ROUTES) {
    test(route, () => {
      assert.deepEqual(rolesWith(...codes), before);
    });
  }

  test("team scope: only HR sees organisation attendance", () => {
    assert.deepEqual(rolesWith("attendance.org.read"), ["hr"]);
  });

  test("leave scope: only HR sees and reviews everyone's leave", () => {
    assert.deepEqual(rolesWith("leave.org.read"), ["hr"]);
  });

  test("the shared HR notification inbox is HR's only", () => {
    assert.deepEqual(rolesWith("notification.read"), ["hr"]);
  });

  test("regularisation: everyone asks (HR users too), managers and HR review", () => {
    assert.deepEqual(rolesWith("attendance.regularise"), ROLES);
    assert.deepEqual(rolesWith("attendance.regularisation.review"), ["hr", "manager"]);
  });

  test("manual attendance entry is HR's only", () => {
    assert.deepEqual(rolesWith("attendance.manual_entry"), ["hr"]);
    assert.deepEqual(rolesWith("employee.correct"), ["hr"]);
    assert.deepEqual(rolesWith("employee.clearance.manage"), ["hr"]);
  });
});

describe("catalogue", () => {
  test("codes are unique and every default grant exists", () => {
    assert.equal(new Set(PERMISSION_CODES).size, PERMISSION_CODES.length);
    for (const role of ROLES) {
      for (const code of DEFAULT_ROLE_PERMISSIONS[role]) assert.ok(PERMISSION_CODES.includes(code), `${role}: ${code}`);
    }
    for (const code of [...NOT_GRANTED_BY_DEFAULT, ...NOT_FOR_HR]) assert.ok(PERMISSION_CODES.includes(code), code);
  });

  test("HR users keep their own attendance and leave (they are employees too)", () => {
    const own = ["attendance.check_in", "attendance.check_out", "attendance.lunch", "attendance.own.read", "attendance.regularise", "leave.apply", "leave.own.read", "leave.cancel"];
    assert.deepEqual([...OWN_ATTENDANCE_AND_LEAVE].sort(), [...own].sort());
    for (const role of ROLES) {
      for (const code of own) assert.ok(DEFAULT_ROLE_PERMISSIONS[role].includes(code), `${role}: ${code}`);
    }
    for (const code of own) {
      assert.ok(!NOT_FOR_HR.includes(code), `${code} must not be withheld from HR`);
      assert.ok(!NOT_GRANTED_BY_DEFAULT.includes(code), code);
    }
    assert.deepEqual([...NOT_FOR_HR], [], "nothing of their own is withheld from HR");
  });

  test("HR has everything except the maker-checker approval and DSC secrets", () => {
    const missing = PERMISSION_CODES.filter((code) => !DEFAULT_ROLE_PERMISSIONS.hr.includes(code));
    assert.deepEqual(missing.sort(), [...NOT_GRANTED_BY_DEFAULT, ...NOT_FOR_HR].sort());
  });

  test("every permission the routes check is in the catalogue", () => {
    const routes = fs.readFileSync(new URL("../src/routes/index.js", import.meta.url), "utf8");
    const used = [...routes.matchAll(/require(?:Any)?Permission\(([^)]*)\)/g)].flatMap((match) =>
      [...match[1].matchAll(/"([^"]+)"/g)].map((code) => code[1])
    );
    assert.ok(used.length > 20, "found the permission checks");
    for (const code of used) assert.ok(PERMISSION_CODES.includes(code), code);
  });

  test("no route in scope still checks roles", () => {
    const routes = fs.readFileSync(new URL("../src/routes/index.js", import.meta.url), "utf8");
    const statements = routes.match(/r\.(get|post|put|patch|delete)\(\s*"\/(employees|attendance|holidays|shifts|tasks|task-assignments|help-requests|reports|performance|dashboard)[^;]*;/g);
    assert.ok(statements.length >= 30);
    for (const statement of statements) {
      assert.doesNotMatch(statement, /\b(admin|hrOnly|adminOrManager|managerOrEmployee|employeeOnly|managerOnly)\b/, statement);
    }
  });
});

describe("legacyRoleDefaults", () => {
  test("a legacy role without a Role document gets its defaults", () => {
    assert.deepEqual(legacyRoleDefaults("manager", []), DEFAULT_ROLE_PERMISSIONS.manager);
    assert.deepEqual(legacyRoleDefaults("manager", ["hr"]), DEFAULT_ROLE_PERMISSIONS.manager);
  });

  test("once the Role document exists (active or not), it alone decides", () => {
    assert.deepEqual(legacyRoleDefaults("manager", ["manager"]), []);
  });

  test("unknown or missing roles get nothing", () => {
    assert.deepEqual(legacyRoleDefaults("auditor", []), []);
    assert.deepEqual(legacyRoleDefaults(undefined, []), []);
  });
});
