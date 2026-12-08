// Pure helpers for src/scripts/backupDatabase.js (tested in
// test/backupPlan.test.js). Nothing here touches the database or the disk.

import { PROD_DB_NAME } from "./envTarget.js";

// Outside the repository, so a backup is never committed or deployed.
export const BACKUP_ROOT = "C:\\hrms-backups";

const DB_NAME_PATTERN = /^[A-Za-z0-9_-]+$/;

// "<dbname>-<yyyy-mm-dd-hhmm>", the time in IST (the business timezone).
export const backupFolderName = (dbName, date = new Date()) => {
  if (!DB_NAME_PATTERN.test(String(dbName || ""))) {
    throw new Error(`Database name "${dbName}" can't be used in a folder name.`);
  }
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(date)
      .map(({ type, value }) => [type, value])
  );
  return `${dbName}-${parts.year}-${parts.month}-${parts.day}-${parts.hour}${parts.minute}`;
};

// mongodump --config file: YAML with the connection string, so it is never
// on the command line (visible to other processes) or in the output. A
// single-quoted YAML string only needs ' doubled.
export const mongodumpConfig = (uri) => {
  if (!uri) throw new Error("MONGO_URI is not configured.");
  if (/[\r\n]/.test(uri)) throw new Error("MONGO_URI contains a line break.");
  return `uri: '${String(uri).replace(/'/g, "''")}'\n`;
};

// mongodump's arguments. Reads from a secondary when the connection string
// doesn't choose, so the backup doesn't load the primary (production shares
// the cluster with hrms_dev).
export const mongodumpArgs = ({ configFile, dbName, outDir, uri = "" }) => {
  const args = [`--config=${configFile}`, `--db=${dbName}`, `--out=${outDir}`];
  if (!/[?&]readPreference=/i.test(uri)) args.push("--readPreference=secondaryPreferred");
  return args;
};

// Per-collection counts from mongodump's log ("done dumping db.coll (12
// documents)"; mongodump 100.20 quotes the namespace in backticks), sorted
// by collection name.
export const parseDumpCounts = (log, dbName) => {
  const counts = new Map();
  const pattern = /done dumping `?([^\s`]+)`? \((\d+) documents?\)/g;
  for (const [, namespace, documents] of String(log).matchAll(pattern)) {
    const prefix = `${dbName}.`;
    if (!namespace.startsWith(prefix)) continue;
    counts.set(namespace.slice(prefix.length), Number(documents));
  }
  return [...counts].map(([collection, documents]) => ({ collection, documents })).sort((a, b) => a.collection.localeCompare(b.collection));
};

// For error output: no connection strings, no user:password@ pairs.
export const redactDumpLog = (text) =>
  String(text)
    .replace(/mongodb(\+srv)?:\/\/\S+/gi, "mongodb$1://<redacted>")
    .replace(/[^\s/:@]+:[^\s/@]+@/g, "<redacted>@");

// Why this run must not back up this database, or "". Production only when
// loadEnv loaded the production file, which it does only after
// scripts-dev/prod.mjs had the name typed (npm run prod -- ...); a
// MONGO_URI set in the shell can't reach it.
export const backupRefusal = ({ target, dbName }) => {
  if (!DB_NAME_PATTERN.test(String(dbName || ""))) return `Database name "${dbName}" isn't a plain name.`;
  if (dbName === "test") return 'MONGO_URI names no database (it would be "test").';
  if (dbName === PROD_DB_NAME && target !== "production") {
    return `"${PROD_DB_NAME}" is production: run it through npm run prod -- src/scripts/backupDatabase.js (asks for the database name).`;
  }
  return "";
};
