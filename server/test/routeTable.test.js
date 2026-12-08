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
import { readdirSync, readFileSync, writeFileSync, statSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";
import { createHash } from "node:crypto";

const here = path.dirname(fileURLToPath(import.meta.url));
const src = path.join(here, "..", "src");
const FIXTURE = path.join(here, "fixtures", "routeTable.json");

const jsFiles = (dir) =>
  readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? jsFiles(full) : name.endsWith(".js") ? [full] : [];
  });

// function -> "relative/path.js#exportName"
const exportNames = async () => {
  const names = new Map();
  const files = [...jsFiles(path.join(src, "modules")).filter((f) => /[\\/](controllers|middleware)[\\/]/.test(f)), ...jsFiles(path.join(src, "middleware"))];
  for (const file of files) {
    const mod = await import(pathToFileURL(file).href);
    const rel = path.relative(src, file).split(path.sep).join("/");
    for (const [key, value] of Object.entries(mod)) {
      if (typeof value === "function" && !names.has(value)) names.set(value, `${rel}#${key}`);
    }
  }
  return names;
};

export const routeTable = async () => {
  const { default: router } = await import("../src/routes/index.js");
  const names = await exportNames();
  // Inline handlers (written in a route file) by a hash of their source,
  // which moving them doesn't change.
  const label = (fn) => names.get(fn) || fn.name || `inline:${createHash("sha1").update(fn.toString().replace(/\s+/g, " ")).digest("hex").slice(0, 10)}`;
  const rows = [];
  const walk = (stack) => {
    for (const layer of stack) {
      if (layer.route) {
        for (const method of Object.keys(layer.route.methods)) {
          rows.push({ method: method.toUpperCase(), path: layer.route.path, chain: layer.route.stack.map((s) => label(s.handle)) });
        }
      } else if (layer.handle?.stack) {
        walk(layer.handle.stack);
      } else {
        rows.push({ method: "USE", path: "", chain: [label(layer.handle)] });
      }
    }
  };
  walk(router.stack);
  return rows;
};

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
  const PUBLIC = ["POST /auth/login", "POST /auth/manager-login", "GET /auth/invite/:token", "POST /auth/invite/:token"];
  const rows = (await routeTable()).filter((r) => r.method !== "USE");
  const open = rows.filter((r) => r.chain[0] !== "middleware/auth.js#protect").map((r) => `${r.method} ${r.path}`);
  assert.deepEqual(open.sort(), [...PUBLIC].sort());
});