// Linking existing users to the Role document of their role
// (linkDefaultRoles.js, init:permissions). Fake models, no database.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

import { linkUsersToDefaultRoles } from "../src/modules/users/services/roleLinking.js";

// Users in memory; find/updateMany understand { role, roles: { $ne } }.
const fakeDb = (users, roleIds) => {
  const writes = [];
  const matches = (filter) => (user) => user.role === filter.role && !(user.roles || []).includes(filter.roles.$ne);
  return {
    writes,
    users,
    RoleModel: { findOne: async ({ code }) => (roleIds[code] ? { _id: roleIds[code] } : null) },
    UserModel: {
      find: async (filter) => users.filter(matches(filter)).map(({ _id, email }) => ({ _id, email })),
      updateMany: async (filter, update) => {
        writes.push({ filter, update });
        let modifiedCount = 0;
        for (const user of users.filter(matches(filter))) {
          user.roles = [...(user.roles || []), update.$addToSet.roles];
          modifiedCount += 1;
        }
        return { modifiedCount };
      },
    },
  };
};

const sample = () =>
  fakeDb(
    [
      { _id: 1, email: "a@x", role: "employee", roles: [] },
      { _id: 2, email: "b@x", role: "employee", roles: ["r-emp"] },
      { _id: 3, email: "c@x", role: "manager" },
      { _id: 4, email: "d@x", role: "hr", roles: [] },
    ],
    { employee: "r-emp", manager: "r-mgr" }
  );

describe("linkUsersToDefaultRoles", () => {
  test("--dry-run lists who would be linked and writes nothing", async () => {
    const db = sample();
    const result = await linkUsersToDefaultRoles({ codes: ["employee", "manager", "hr"], dryRun: true, RoleModel: db.RoleModel, UserModel: db.UserModel });
    assert.deepEqual(
      result.roles.map(({ code, users, linked }) => [code, users.map((user) => user.email), linked]),
      [
        ["employee", ["a@x"], 0],
        ["manager", ["c@x"], 0],
      ]
    );
    assert.deepEqual(result.missingRoles, ["hr"], "no Role document: reported, users untouched");
    assert.equal(db.writes.length, 0);
  });

  test("links only unlinked users with $addToSet, and a second run links nobody", async () => {
    const db = sample();
    const first = await linkUsersToDefaultRoles({ codes: ["employee", "manager"], RoleModel: db.RoleModel, UserModel: db.UserModel });
    assert.deepEqual(first.roles.map((item) => item.linked), [1, 1]);
    assert.ok(db.writes.every(({ update }) => Object.keys(update).join() === "$addToSet"), "only adds the role");
    assert.deepEqual(db.users.find((user) => user._id === 2).roles, ["r-emp"], "already linked: unchanged");

    const second = await linkUsersToDefaultRoles({ codes: ["employee", "manager"], RoleModel: db.RoleModel, UserModel: db.UserModel });
    assert.deepEqual(second.roles.map((item) => item.users.length), [0, 0]);
    assert.equal(db.writes.length, 2, "no write when nobody is unlinked");
  });

  test("the script: --dry-run supported, unknown options refused, goes through runScript", () => {
    const source = fs.readFileSync(new URL("../src/scripts/linkDefaultRoles.js", import.meta.url), "utf8");
    assert.match(source, /process\.argv\.includes\("--dry-run"\)/);
    assert.match(source, /Unknown option/);
    assert.match(source, /await runScript\(/);
  });
});
