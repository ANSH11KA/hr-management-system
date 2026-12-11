// The client decides by permissions (client/src/utils/access.js, menu.js),
// the same codes the server checks, so a custom role works wherever its
// permissions say it should. Only client/src/utils/accountRoles.js looks at
// the signed-in user's roles, and only to name them (HR, Manager, a custom
// role's name). A role check anywhere else fails this test (2026-12-11).
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const clientSrc = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../client/src");
const HELPER = path.join(clientSrc, "utils", "accountRoles.js");

const files = (dir) =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return files(full);
    return /\.(jsx?|tsx?)$/.test(entry.name) && !/\.test\./.test(entry.name) ? [full] : [];
  });

const USER = String.raw`(?<![\w.$])(user|loggedInUser|currentUser|authUser)\??\.`;
const RULES = [
  // user.role / user?.role (not employee.user.role, form.role, dashboard.role).
  ["reads the account type", new RegExp(`${USER}role\\b(?!s|List)`)],
  // user.roles / user?.roleList: the roles given on User access.
  ["reads the roles given", new RegExp(`${USER}(roles|roleList)\\b`)],
  // The role helpers other than the label.
  ["uses a role helper", /\b(userRoles|hasRole|accessLevel)\b/],
  // A role name looked up in a list of roles.
  ["checks a role name", /\broles?\??\.(includes|some|indexOf)\(\s*["'](hr|manager|employee)["']/],
];

const offences = (line) => RULES.filter(([, pattern]) => pattern.test(line)).map(([name]) => name);

describe("client: no role checks, only permissions", () => {
  it("no file but utils/accountRoles.js looks at the signed-in user's roles", { skip: !fs.existsSync(clientSrc) && "client not checked out" }, () => {
    const found = [];
    for (const file of files(clientSrc)) {
      if (file === HELPER) continue;
      fs.readFileSync(file, "utf8")
        .split(/\r?\n/)
        .forEach((line, i) => {
          const hit = offences(line);
          if (hit.length) found.push(`${path.relative(clientSrc, file)}:${i + 1} (${hit.join(", ")}): ${line.trim()}`);
        });
    }
    assert.deepEqual(found, [], `Decide by permissions with can / canAny / scopeOf from utils/access.js:\n${found.join("\n")}`);
  });

  it("the patterns catch role checks and let other data through", () => {
    for (const line of [
      'const isAdmin = user?.role === "hr";',
      'if (loggedInUser?.role !== "manager") {',
      "roleLabel[user.role]",
      'const promoted = user.roles.includes("hr");',
      "user?.roleList.find(Boolean)",
      'import { hasRole } from "../utils/accountRoles";',
      'const level = accessLevel(user);',
      'userRoles(user).includes("manager")',
      'if (roles.includes("hr")) return true;',
    ]) {
      assert.ok(offences(line).length, line);
    }
    for (const line of [
      'role: employee.user?.role || "employee",',
      'login.role === "manager"',
      'd?.role === "hr"',
      'form.role === "employee"',
      "const list = roles.data?.roles || [];",
      'const label = accessLabel(user);',
      'can(user, "leave.review")',
    ]) {
      assert.deepEqual(offences(line), [], line);
    }
  });
});
