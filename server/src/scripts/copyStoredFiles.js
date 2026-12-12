// Copies every uploaded file from one file store to another, e.g. from this
// computer's disk into the database, or later from the database to a new
// adapter. Files already in the target are skipped; the target's budget
// (FILE_STORAGE_BUDGET_MB) is respected. Nothing is deleted from the source.
//
//   node src/scripts/copyStoredFiles.js --from local --to database --dry-run
//   node src/scripts/copyStoredFiles.js --from local --to database
//
// Prints counts and sizes only. Dry run first.
import "../config/dns.js";
import "../config/loadEnv.js";

import { runScript } from "../config/runScript.js";
import { createFileStore } from "../shared/storage/fileStore.js";
import { STORAGE_DRIVERS, storageBudgetBytes } from "../shared/storage/storageConfig.js";
import { copyStoredFiles } from "../modules/files/services/fileReferences.js";

const args = process.argv.slice(2);
const value = (flag) => {
  const at = args.indexOf(flag);
  return at >= 0 ? args[at + 1] : undefined;
};
const from = value("--from");
const to = value("--to");
const dryRun = args.includes("--dry-run");
const known = new Set(["--from", "--to", "--dry-run", from, to]);
if (!STORAGE_DRIVERS.includes(from) || !STORAGE_DRIVERS.includes(to) || from === to || args.some((arg) => !known.has(arg))) {
  console.error("Usage: node src/scripts/copyStoredFiles.js --from local|database --to database|local [--dry-run]");
  process.exit(1);
}

const mb = (bytes) => `${(bytes / (1024 * 1024)).toFixed(1)} MB`;

const main = async () => {
  const budget = storageBudgetBytes();
  const result = await copyStoredFiles({ from: createFileStore(from), to: createFileStore(to), budgetBytes: budget, dryRun });
  const verb = dryRun ? "would be copied" : "copied";
  console.log(`${dryRun ? "[dry run] " : ""}From ${from} to ${to}: ${result.files} file(s), ${mb(result.bytes)} in the source.`);
  console.log(`  ${result.copied} ${verb} (${mb(result.copiedBytes)}); ${result.skipped} already there; ${result.refused} refused by the ${mb(budget)} budget.`);
  if (dryRun) console.log("Nothing was written.");
  if (result.refused) process.exitCode = 1;
};

await runScript("copyStoredFiles", main, { connect: true, timeoutMs: 60 * 60 * 1000 });
