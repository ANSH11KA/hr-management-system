// The API's route table (method, path, middleware chain), compared with
// test/fixtures/routeTable.json, recorded before routes/index.js was split
// into one file per module. The split must leave the table identical:
//   - the same routes with the same middleware, in the same order within
//     each chain;
//   - wherever two routes could match the same request (e.g. GET
//     /employees/:id and GET /employees/report), the same one comes first.
// Handlers and middleware are named by the module export they come from
// (e.g. modules/users/controllers/roles.js#listRoles); permission checks by
// their codes (requirePermission(role.read)).
//
// After an intended route change, re-record with:
//   UPDATE_ROUTE_TABLE=1 node --test test/routeTable.test.js
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

import { routeTable } from "./helpers/routeTable.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const FIXTURE = path.join(here, "fixtures", "routeTable.json");

const key = (row) => `${row.method} ${row.path} :: ${row.chain.join(" > ")}`;

// Could `a` (a pattern) match a request for `b`'s literal-or-param path?
const overlaps = (a, b) => {
  const x = a.split("/");
  const y = b.split("/");
  if (x.length !== y.length) return false;
  return x.every((seg, i) => seg === y[i] || seg.startsWith(":") || y[i].startsWith(":"));
};

test("the route table is unchanged (see the header to re-record it)", async () => {
  const rows = await routeTable();
  if (process.env.UPDATE_ROUTE_TABLE === "1") {
    writeFileSync(FIXTURE, `${JSON.stringify(rows, null, 1)}\n`);
    return;
  }
  const recorded = JSON.parse(readFileSync(FIXTURE, "utf8"));

  // 1. The same routes, each with the same middleware chain.
  assert.deepEqual([...rows.map(key)].sort(), [...recorded.map(key)].sort());

  // 2. Overlapping routes keep their order.
  const position = new Map(rows.map((row, i) => [key(row), i]));
  const swapped = [];
  for (let i = 0; i < recorded.length; i += 1) {
    for (let j = i + 1; j < recorded.length; j += 1) {
      const a = recorded[i];
      const b = recorded[j];
      if (a.method !== b.method || a.method === "USE" || !overlaps(a.path, b.path)) continue;
      if (position.get(key(a)) > position.get(key(b))) swapped.push(`${a.method} ${a.path} now after ${b.path}`);
    }
  }
  assert.deepEqual(swapped, []);
});

test("every route starts with protect, apart from the listed public ones", async () => {
  const PUBLIC = ["POST /auth/login", "POST /auth/manager-login", "GET /auth/invite/:token", "POST /auth/invite/:token", "POST /auth/password-reset/request", "POST /auth/password-reset/confirm"];
  const rows = (await routeTable()).filter((r) => r.method !== "USE");
  const open = rows.filter((r) => r.chain[0] !== "middleware/auth.js#protect").map((r) => `${r.method} ${r.path}`);
  assert.deepEqual(open.sort(), [...PUBLIC].sort());
});