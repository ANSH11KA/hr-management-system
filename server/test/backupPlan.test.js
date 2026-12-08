// src/scripts/backupDatabase.js: folder name, the connection string kept
// off the command line and out of the output, production only when
// confirmed.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  BACKUP_ROOT,
  backupFolderName,
  backupRefusal,
  mongodumpArgs,
  mongodumpConfig,
  parseDumpCounts,
  redactDumpLog,
} from "../src/config/backupPlan.js";

const serverDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const uri = "mongodb+srv://admin:s3cr'et@cluster0.example.net/hrms_dev?retryWrites=true";

describe("backupFolderName", () => {
  test("<dbname>-<yyyy-mm-dd-hhmm> in IST", () => {
    assert.equal(backupFolderName("hrms", new Date("2026-12-08T19:35:00Z")), "hrms-2026-12-09-0105");
    assert.equal(backupFolderName("hrms_dev", new Date("2026-01-02T03:04:00Z")), "hrms_dev-2026-01-02-0834");
  });

  test("refuses names that aren't plain", () => {
    for (const name of ["", "../x", "a b", "C:\\x", undefined]) assert.throws(() => backupFolderName(name));
  });

  test("the root is outside the repository", () => {
    assert.ok(path.relative(path.resolve(serverDir, ".."), BACKUP_ROOT).startsWith(".."));
  });
});

describe("connection string", () => {
  test("goes into the config file, quoted for YAML", () => {
    assert.equal(mongodumpConfig(uri), "uri: 'mongodb+srv://admin:s3cr''et@cluster0.example.net/hrms_dev?retryWrites=true'\n");
    assert.throws(() => mongodumpConfig(""));
    assert.throws(() => mongodumpConfig("mongodb://h/db\nx: y"));
  });

  test("never in mongodump's arguments", () => {
    const args = mongodumpArgs({ configFile: "C:/tmp/c.yaml", dbName: "hrms_dev", outDir: "C:/hrms-backups/x", uri });
    assert.ok(!args.some((arg) => arg.includes("mongodb") || arg.includes("s3cr")));
    assert.deepEqual(args, ["--config=C:/tmp/c.yaml", "--db=hrms_dev", "--out=C:/hrms-backups/x", "--readPreference=secondaryPreferred"]);
  });

  test("a read preference in the connection string is left to it", () => {
    const args = mongodumpArgs({ configFile: "c", dbName: "d", outDir: "o", uri: "mongodb://h/d?readPreference=primary" });
    assert.ok(!args.some((arg) => arg.startsWith("--readPreference")));
  });

  test("redacted from error output", () => {
    const out = redactDumpLog(`error connecting to ${uri}\nauth failed for admin:s3cret@cluster0`);
    assert.ok(!out.includes("s3cr"));
    assert.ok(!out.includes("admin:"));
  });
});

describe("parseDumpCounts", () => {
  test("counts of the target database, sorted", () => {
    const log = [
      "2026-12-08T10:00:00.000+0530\twriting hrms_dev.users to C:\\hrms-backups\\x\\hrms_dev\\users.bson",
      "2026-12-08T10:00:01.000+0530\tdone dumping `hrms_dev.users` (12 documents)",
      "2026-12-08T10:00:01.000+0530\tdone dumping hrms_dev.attendances (1 document)",
      "2026-12-08T10:00:01.000+0530\tdone dumping hrms_dev.empty (0 documents)",
      "2026-12-08T10:00:01.000+0530\tdone dumping other.users (5 documents)",
    ].join("\n");
    assert.deepEqual(parseDumpCounts(log, "hrms_dev"), [
      { collection: "attendances", documents: 1 },
      { collection: "empty", documents: 0 },
      { collection: "users", documents: 12 },
    ]);
  });
});

describe("backupRefusal", () => {
  test("production only through npm run prod", () => {
    assert.equal(backupRefusal({ target: "production", dbName: "hrms" }), "");
    assert.match(backupRefusal({ target: "preset", dbName: "hrms" }), /npm run prod/);
    assert.match(backupRefusal({ target: "development", dbName: "hrms" }), /npm run prod/);
  });

  test("development databases; no unnamed database", () => {
    assert.equal(backupRefusal({ target: "development", dbName: "hrms_dev" }), "");
    assert.match(backupRefusal({ target: "development", dbName: "test" }), /names no database/);
  });

  test("the script never connects through Mongoose or writes", () => {
    const source = fs.readFileSync(path.join(serverDir, "src/scripts/backupDatabase.js"), "utf8");
    assert.match(source, /connect: false/);
    assert.doesNotMatch(source, /mongorestore|--drop|deleteMany|insertMany|updateMany/);
    assert.doesNotMatch(source, /console\.(log|error)\([^)]*uri\b/);
  });
});
