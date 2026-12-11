// The client decides HR / manager views by the same rule as the server's
// authorize(): account type or an active role given on User access. Only
// client/src/utils/accountRoles.js reads the signed-in user's account type
// (user.role); a direct check elsewhere would treat an employee promoted to
// HR or Manager on User access as an employee again.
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

// user.role / user?.role / loggedInUser.role / currentUser.role (not
// employee.user.role, form.role, dashboard.role or user.roles).
const DIRECT = /(?<![\w.$])(user|loggedInUser|currentUser|authUser)\??\.role\b(?!s)/;

describe("client: role checks go through utils/accountRoles.js", () => {
  it("no file but the helper reads the signed-in user's account type", { skip: !fs.existsSync(clientSrc) && "client not checked out" }, () => {
    const found = [];
    for (const file of files(clientSrc)) {
      if (file === HELPER) continue;
      fs.readFileSync(file, "utf8")
        .split(/\r?\n/)
        .forEach((line, i) => {
          if (DIRECT.test(line)) found.push(`${path.relative(clientSrc, file)}:${i + 1}: ${line.trim()}`);
        });
    }
    assert.deepEqual(found, [], `Use hasRole / accessLevel / userRoles from utils/accountRoles.js instead:\n${found.join("\n")}`);
  });

  it("the pattern catches the old checks and lets other data through", () => {
    for (const line of ['const isAdmin = user?.role === "hr";', 'if (loggedInUser?.role !== "manager") {', "const role = String(user?.role || '');", "roleLabel[user.role]"]) assert.ok(DIRECT.test(line), line);
    for (const line of ['role: employee.user?.role || "employee",', 'login.role === "manager"', 'd?.role === "hr"', "user.roles", "user?.roles"]) assert.ok(!DIRECT.test(line), line);
  });
});
