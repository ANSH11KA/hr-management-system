// The API's live route table: method, path and middleware chain of every
// route, in mount order. Handlers and middleware are named by the module
// export they come from (e.g. modules/users/controllers/roles.js#listRoles);
// permission checks by their codes (requirePermission(role.read)).
// Used by test/routeTable.test.js, test/routeGuards.test.js and
// scripts-dev/routeInventory.mjs. Imports the routes only: no database.
import { readdirSync, statSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";
import { createHash } from "node:crypto";

const src = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "src");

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
  const { default: router } = await import(pathToFileURL(path.join(src, "routes", "index.js")).href);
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

// The guards of a chain (everything before the handler).
export const PROTECT = "middleware/auth.js#protect";
export const isPermissionCheck = (step) => /^require(Any)?Permission\(/.test(step);
export const permissionCodes = (chain) =>
  chain.filter(isPermissionCheck).map((step) => step.replace(/^require(Any)?Permission\((.*)\)$/, "$2").split(", "));
