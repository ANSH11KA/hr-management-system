// The text of every route file, in mount order (shared.js first), for tests
// that check how routes are declared. Routes live in src/routes/*.routes.js,
// mounted from src/routes/index.js.
import fs from "node:fs";

const dir = new URL("../../src/routes/", import.meta.url);

export const routeSource = () => {
  const index = fs.readFileSync(new URL("index.js", dir), "utf8");
  const files = [...index.matchAll(/from "\.\/([\w.]+\.routes\.js)"/g)].map((m) => m[1]);
  return ["shared.js", ...files, "index.js"].map((file) => fs.readFileSync(new URL(file, dir), "utf8")).join("\n");
};