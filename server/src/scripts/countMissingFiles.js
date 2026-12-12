// Reads only. Counts records whose uploaded file is gone from the file
// store (they stay; the app shows "File missing, please upload again"
// where the file would open).
//
//   node src/scripts/countMissingFiles.js                     dev database (hrms_dev), local disk store
//   npm run prod -- src/scripts/countMissingFiles.js          production (database store)
//   ... --store database|local                                check another store
//
// Prints counts only: no names, file names or ids. Writes nothing: no
// updates, no index builds, no collections created.
// Before the file-storage release, production files were on Render's disk:
// once production uses the database store, every older file counts as
// missing here, and HR uploads them again.
import "../config/dns.js";
import "../config/loadEnv.js";
import mongoose from "mongoose";

import { runScript } from "../config/runScript.js";
import { createFileStore } from "../shared/storage/fileStore.js";
import { STORAGE_DRIVERS, storageDriver } from "../shared/storage/storageConfig.js";
import { countMissingFiles } from "../modules/files/services/fileReferences.js";

mongoose.set("autoIndex", false);
mongoose.set("autoCreate", false);

const args = process.argv.slice(2);
const storeAt = args.indexOf("--store");
const driver = storeAt >= 0 ? args[storeAt + 1] : storageDriver();
const unknown = args.filter((arg, i) => !(i === storeAt || i === storeAt + 1));
if (unknown.length || !STORAGE_DRIVERS.includes(driver)) {
  console.error("Usage: node src/scripts/countMissingFiles.js [--store database|local]");
  process.exit(1);
}

const main = async () => {
  const rows = await countMissingFiles(createFileStore(driver));
  console.log(`Read only. File store checked: ${driver}.`);
  const width = Math.max(...rows.map((row) => row.label.length));
  for (const row of rows) {
    console.log(`  ${row.label.padEnd(width)}  records with files ${row.records}, files ${row.files}, missing ${row.missing} (in ${row.recordsMissing} record(s))`);
  }
  const files = rows.reduce((sum, row) => sum + row.files, 0);
  const missing = rows.reduce((sum, row) => sum + row.missing, 0);
  console.log(`${files} file(s) referenced, ${missing} missing. Nothing was written.`);
};

await runScript("countMissingFiles", main);
