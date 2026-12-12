// Every route is guarded by a permission (requirePermission /
// requireAnyPermission) after protect, apart from the routes listed here
// on purpose. A new route without a permission check fails this test until
// it either gets one or is added below with its reason (Day 7 step 1, route
// inventory; docs/ROUTE_INVENTORY.md).
import { test } from "node:test";
import assert from "node:assert/strict";

import { PROTECT, isPermissionCheck, routeTable } from "./helpers/routeTable.js";

// No token needed: signing in and the invite link (a one-time token is the
// credential; rate limited in app.js).
const PUBLIC = {
  "POST /auth/login": "employee and HR sign-in",
  "POST /auth/manager-login": "manager sign-in",
  "GET /auth/invite/:token": "invite link: shows who the invite is for",
  "POST /auth/invite/:token": "invite link: sets the first password",
  "POST /auth/password-reset/request": "forgot password: a code to the account's own email (same answer for any email)",
  "POST /auth/password-reset/confirm": "forgot password: the emailed code sets a new password (the code is the credential)",
};

// Any signed-in user, whatever their permissions.
const SIGNED_IN_ONLY = {
  "GET /auth/me": "the signed-in user's own account",
  "POST /auth/change-password": "change my own password (req.user only)",
  "GET /employees/me/background": "my own education, contacts and experience (req.employee only)",
  "PUT /employees/me/emergency-contacts": "change my own emergency contacts (req.employee only; HR is told)",
  "GET /employees/me/resume": "open my own resume (req.employee only)",
  "PUT /employees/me/resume": "replace my own resume (req.employee only; HR is told)",
  "DELETE /employees/me/resume": "remove my own resume (req.employee only; HR is told)",
  "GET /leave-types": "leave type names and rules, shown to everyone who can apply or review",
  "GET /organization/pincode/:pin": "public postal data for address forms",
  "GET /organization/pincode/:pin/localities": "public postal data for address forms",
  "GET /celebrations": "birthdays (day and month only, hidden ones left out) and work anniversaries, for everyone",
  "PUT /celebrations/me": "hide or show my own birthday (req.employee only)",
  "GET /awards/current": "the current awards, shown to everyone",
  "GET /awards/employee/:employeeId": "an employee's awards, public recognition shown on their Profile",
  "GET /awards/past": "past awards, public recognition on the Celebrations page",
  "GET /celebrations/photo/:employeeId": "photos only of people the Celebrations page shows (celebrating in the next 7 days or holding an award) or your own; anyone else 404",
  "POST /celebrations/wishes": "a fixed wish to a colleague celebrating today, once per sender, person and day, never to yourself",
};

const rows = (await routeTable()).filter((r) => r.method !== "USE");
const id = (r) => `${r.method} ${r.path}`;

test("every signed-in route requires a permission, apart from the listed ones", () => {
  const withoutPermission = rows
    .filter((r) => r.chain[0] === PROTECT && !r.chain.some(isPermissionCheck))
    .map(id)
    .sort();
  assert.deepEqual(withoutPermission, Object.keys(SIGNED_IN_ONLY).sort());
});

test("the public routes are exactly the listed ones", () => {
  const open = rows.filter((r) => r.chain[0] !== PROTECT).map(id).sort();
  assert.deepEqual(open, Object.keys(PUBLIC).sort());
});

test("a permission check always comes after protect", () => {
  const early = rows.filter((r) => {
    const permission = r.chain.findIndex(isPermissionCheck);
    return permission >= 0 && r.chain.indexOf(PROTECT) > permission;
  });
  assert.deepEqual(early.map(id), []);
});

test("no route relies on a role check alone", () => {
  const roleOnly = rows.filter((r) => r.chain.some((step) => /^authorize\(/.test(step)) && !r.chain.some(isPermissionCheck));
  assert.deepEqual(roleOnly.map(id), []);
});

test("the lists name only routes that exist", () => {
  const all = new Set(rows.map(id));
  assert.deepEqual([...Object.keys(PUBLIC), ...Object.keys(SIGNED_IN_ONLY)].filter((key) => !all.has(key)), []);
});
