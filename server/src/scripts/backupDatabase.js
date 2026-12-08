// Backs up the target database with mongodump into
// C:\hrms-backups\<dbname>-<yyyy-mm-dd-hhmm> (IST), outside the repository.
//
//   node src/scripts/backupDatabase.js                              hrms_dev
//   npm run prod -- src/scripts/backupDatabase.js                   production (asks for the database name)
//
// Read-only on the database (mongodump reads; a secondary when the
// connection string doesn't choose). The connection string goes to
// mongodump in a temporary --config file (private temp folder, deleted
// afterwards), never on the command line; mongodump's own log is not
// shown. Prints only the database name, the folder and the document count
// of each collection. Needs MongoDB Database Tools (mongodump 100.x) on PATH.
// Restore drills go to a local MongoDB, never to Atlas.
import "../config/dns.js";
import "../config/loadEnv.js";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { ENV_TARGET } from "../config/loadEnv.js";
import { assertDatabaseBeforeConnect } from "../config/dbGuard.js";
import { runScript } from "../config/runScript.js";
import {
  BACKUP_ROOT,
  backupFolderName,
  backupRefusal,
  mongodumpArgs,
  mongodumpConfig,
  parseDumpCounts,
  redactDumpLog,
} from "../config/backupPlan.js";

const unknown = process.argv.slice(2);
if (unknown.length) {
  console.error(`Unknown option: ${unknown.join(" ")}\nUsage: node src/scripts/backupDatabase.js`);
  process.exit(1);
}

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");

// Removed however the process ends (including the runScript watchdog).
let tempDir = null;
let child = null;
const cleanUp = () => {
  if (child && child.exitCode === null) child.kill();
  if (tempDir) fs.rmSync(tempDir, { recursive: true, force: true });
  tempDir = null;
};
process.on("exit", cleanUp);

const runMongodump = (args) =>
  new Promise((resolve, reject) => {
    let log = "";
    child = spawn("mongodump", args, { stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    child.stdout.on("data", (chunk) => (log += chunk));
    child.stderr.on("data", (chunk) => (log += chunk));
    child.on("error", (error) =>
      reject(new Error(error.code === "ENOENT" ? "mongodump not found: install MongoDB Database Tools and put them on PATH." : error.message))
    );
    child.on("close", (code) => resolve({ code, log }));
  });

const main = async () => {
  const uri = process.env.MONGO_URI;
  const dbName = assertDatabaseBeforeConnect(uri);
  const refusal = backupRefusal({ target: ENV_TARGET, dbName });
  if (refusal) throw new Error(refusal);

  const folder = path.join(BACKUP_ROOT, backupFolderName(dbName));
  if (!path.relative(repoRoot, folder).startsWith("..")) throw new Error("The backup folder must be outside the repository.");
  if (fs.existsSync(folder)) throw new Error(`${folder} already exists; wait a minute and run again.`);
  fs.mkdirSync(BACKUP_ROOT, { recursive: true });
  console.log(`Folder: ${folder}`);

  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "hrms-dump-"));
  const configFile = path.join(tempDir, "mongodump.yaml");
  fs.writeFileSync(configFile, mongodumpConfig(uri), { mode: 0o600 });

  let result;
  try {
    result = await runMongodump(mongodumpArgs({ configFile, dbName, outDir: folder, uri }));
  } finally {
    cleanUp();
  }

  if (result.code !== 0) {
    const tail = redactDumpLog(result.log).trim().split(/\r?\n/).slice(-8).join("\n");
    fs.rmSync(folder, { recursive: true, force: true });
    throw new Error(`mongodump exited with code ${result.code}; the incomplete folder was removed.\n${tail}`);
  }

  const counts = parseDumpCounts(result.log, dbName);
  if (!counts.length) throw new Error(`mongodump finished but reported no collections of ${dbName}; check ${folder}.`);
  const files = fs.readdirSync(path.join(folder, dbName)).filter((name) => name.endsWith(".bson")).length;
  if (files !== counts.length) {
    console.error(`Warning: ${files} collection file(s) in the folder, but mongodump reported ${counts.length}; check the folder.`);
    process.exitCode = 1;
  }
  const width = Math.max(...counts.map(({ collection }) => collection.length));
  for (const { collection, documents } of counts) console.log(`  ${collection.padEnd(width)}  ${documents}`);
  const total = counts.reduce((sum, { documents }) => sum + documents, 0);
  console.log(`${counts.length} collection(s), ${total} document(s).`);
};

await runScript("backupDatabase", main, { connect: false, timeoutMs: 60 * 60 * 1000 });
