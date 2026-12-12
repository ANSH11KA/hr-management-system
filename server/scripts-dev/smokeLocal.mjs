// The usual smoke run, on a throwaway database on the LOCAL MongoDB:
//
//   npm run smoke:local            node --env-file=.env.development.local scripts-dev/smokeLocal.mjs
//   npm run smoke:local -- --keep  keep hrms_smoke afterwards (to look at it)
//
// 1. drops hrms_smoke on 127.0.0.1 (nothing else is accepted)
// 2. seeds it (demo accounts; the seed then runs init:permissions), with
//    EXPECTED_DB_NAME=hrms_smoke; the seed's one-time demo password is not
//    printed (the smoke test signs its sessions with the dev JWT_SECRET)
// 3. starts its own API on SMOKE_LOCAL_PORT (default 5006) against it
// 4. runs scripts-dev/smoke.mjs against that API
// 5. stops the API and drops hrms_smoke (unless --keep)
//
// Nothing is written to Atlas. The keys (JWT_SECRET, EMPLOYEE_DATA_KEY, ...)
// come from .env.development.local; only the database, port and origin are
// replaced. For a run on hrms_dev on purpose (e.g. before a deploy), use
// npm run dev and npm run smoke:dev as before.
import { spawn } from "node:child_process";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import mongoose from "mongoose";

const serverDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DB = "hrms_smoke";
const URI = process.env.SMOKE_LOCAL_URI || `mongodb://127.0.0.1:27017/${DB}?directConnection=true`;
const PORT = String(process.env.SMOKE_LOCAL_PORT || 5006);
const keep = process.argv.includes("--keep");

const parsed = new URL(URI.replace(/^mongodb:/, "http:"));
if (!/^mongodb:\/\//.test(URI) || !["127.0.0.1", "localhost"].includes(parsed.hostname) || parsed.pathname !== `/${DB}`) {
  console.error(`Refused: smoke:local only uses ${DB} on the local MongoDB (127.0.0.1 or localhost).`);
  process.exit(1);
}

const env = {
  ...process.env,
  MONGO_URI: URI,
  EXPECTED_DB_NAME: DB,
  PORT,
  CLIENT_URL: "http://localhost:5173",
  SMOKE_API_URL: `http://localhost:${PORT}/api`,
  DEMO_PASSWORD: "",
  HRMS_TARGET: "development",
  NODE_ENV: "development",
  LOG_LEVEL: process.env.SMOKE_LOG_LEVEL || "warn",
  // Uploads go into hrms_smoke itself (GridFS), as in production.
  FILE_STORAGE: process.env.SMOKE_FILE_STORAGE || "database",
  // The automatic daily check stays off: the smoke runs the jobs itself.
  JOBS_AUTORUN: "off",
};
delete env.HRMS_PROD_CONFIRMED;

const portInUse = (port) =>
  new Promise((resolve) => {
    const socket = net.connect({ port: Number(port), host: "127.0.0.1" });
    socket.once("connect", () => {
      socket.destroy();
      resolve(true);
    });
    socket.once("error", () => resolve(false));
  });

// Runs a node script; resolves with its exit code. filter: drops lines.
const run = (args, { filter = null, quiet = false } = {}) =>
  new Promise((resolve) => {
    const child = spawn(process.execPath, args, { cwd: serverDir, env, stdio: filter || quiet ? ["ignore", "pipe", "pipe"] : "inherit" });
    if (filter || quiet) {
      const out = (stream, sink) =>
        stream.on("data", (chunk) => {
          for (const line of String(chunk).split(/\r?\n/)) if (line && !quiet && !filter.test(line)) sink.write(`${line}\n`);
        });
      out(child.stdout, process.stdout);
      out(child.stderr, process.stderr);
    }
    child.on("exit", (code) => resolve(code ?? 1));
  });

const dropDatabase = async () => {
  await mongoose.connect(URI, { serverSelectionTimeoutMS: 5000 });
  if (mongoose.connection.db.databaseName !== DB) throw new Error(`Connected to ${mongoose.connection.db.databaseName}, not ${DB}.`);
  await mongoose.connection.db.dropDatabase();
  await mongoose.disconnect();
};

const waitForApi = async (child, ms = 60000) => {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    if (child.exitCode !== null) return false;
    try {
      await fetch(`http://localhost:${PORT}/`);
      return true;
    } catch {
      await new Promise((r) => setTimeout(r, 500));
    }
  }
  return false;
};

let api = null;
let code = 1;
const started = Date.now();
try {
  if (await portInUse(PORT)) throw new Error(`Port ${PORT} is in use. Set SMOKE_LOCAL_PORT to a free port.`);

  console.log(`smoke:local: ${DB} on ${parsed.hostname}, API on :${PORT}`);
  await dropDatabase();
  console.log(`  ${DB} emptied; seeding (demo accounts, then init:permissions)…`);
  const seeded = await run(["src/seed.js", "--yes"], { filter: /demo password|DEMO_PASSWORD/i });
  if (seeded !== 0) throw new Error(`The seed failed (exit ${seeded}).`);

  console.log(`  starting the API on :${PORT}…`);
  const apiLog = [];
  api = spawn(process.execPath, ["src/app.js"], { cwd: serverDir, env, stdio: ["ignore", "pipe", "pipe"] });
  for (const stream of [api.stdout, api.stderr]) stream.on("data", (chunk) => apiLog.push(String(chunk)));
  if (!(await waitForApi(api))) {
    process.stderr.write(apiLog.join("").slice(-4000));
    throw new Error("The API did not start.");
  }

  console.log("  running the smoke test…\n");
  code = await run(["scripts-dev/smoke.mjs"]);
  if (code !== 0) {
    const tail = apiLog.join("").split(/\r?\n/).filter((l) => /error|warn/i.test(l)).slice(-20);
    if (tail.length) console.log(`\nAPI warnings/errors (last ${tail.length}):\n${tail.join("\n")}`);
  }
} catch (error) {
  console.error(`smoke:local: ${error.message}`);
  code = 1;
} finally {
  if (api && api.exitCode === null) {
    const exited = new Promise((resolve) => api.once("exit", resolve));
    api.kill();
    await Promise.race([exited, new Promise((resolve) => setTimeout(resolve, 3000))]);
  }
  if (!keep) {
    try {
      await dropDatabase();
      console.log(`\nsmoke:local: ${DB} dropped.`);
    } catch (error) {
      console.error(`smoke:local: could not drop ${DB}: ${error.message}`);
    }
  } else console.log(`\nsmoke:local: ${DB} kept (--keep).`);
  console.log(`smoke:local: ${((Date.now() - started) / 60000).toFixed(1)} min, exit ${code}.`);
  process.exit(code);
}
