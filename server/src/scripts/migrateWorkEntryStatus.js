// One-off migration: work breakdowns made before plans existed become Done
// (docs/WORK_BREAKDOWN.md, "Plans"). Run once per database after the
// deploy that brings plans; running it again changes nothing.
//   npm run migrate:breakdown-status -- --dry-run
//   npm run migrate:breakdown-status
//   npm run prod -- src/scripts/migrateWorkEntryStatus.js --dry-run
//
// Every breakdown without a status gets status "done", doneAt = when it
// was last changed (or added), doneBy = who added it, and position 0.
// Prints counts only, never what was typed. Also reports how many of them
// were converted from old task steps that weren't Completed (they become
// Done too, as every existing breakdown does).
import "../config/dns.js";
import "../config/loadEnv.js";
import { runScript } from "../config/runScript.js";
import WorkEntry from "../modules/work-breakdown/models/WorkEntry.js";

const dryRun = process.argv.includes("--dry-run");
const MISSING = { $or: [{ status: { $exists: false } }, { status: null }] };

const main = async () => {
  const col = WorkEntry.collection;
  const [total, missing, deleted, byParent, oldSteps, noPosition] = await Promise.all([
    col.countDocuments({}),
    col.countDocuments(MISSING),
    col.countDocuments({ ...MISSING, deletedAt: { $ne: null } }),
    col.aggregate([{ $match: MISSING }, { $group: { _id: "$parentType", n: { $sum: 1 } } }]).toArray(),
    col.countDocuments({ ...MISSING, "legacyStep.data.status": { $exists: true, $ne: "Completed" } }),
    col.countDocuments({ position: { $exists: false } }),
  ]);
  const prefix = dryRun ? "[dry run] " : "";
  console.log(`${prefix}Breakdowns: ${total}. Without a status: ${missing} (deleted ones among them: ${deleted}).`);
  console.log(`${prefix}  by parent: ${byParent.map((g) => `${g._id} ${g.n}`).join(", ") || "none"}`);
  console.log(`${prefix}  converted from old task steps that weren't Completed: ${oldSteps} (they become Done too)`);
  console.log(`${prefix}Without a position: ${noPosition}.`);

  if (dryRun) {
    console.log(`${prefix}Would set status "done" on ${missing} and position 0 on ${noPosition}. Nothing was written.`);
    return;
  }
  if (missing) {
    const result = await col.updateMany(MISSING, [
      {
        $set: {
          status: "done",
          doneAt: { $ifNull: ["$doneAt", { $ifNull: ["$updatedAt", "$createdAt"] }] },
          doneBy: { $ifNull: ["$doneBy", "$createdBy"] },
        },
      },
    ]);
    console.log(`Set status "done" on ${result.modifiedCount}.`);
  }
  if (noPosition) {
    const result = await col.updateMany({ position: { $exists: false } }, { $set: { position: 0 } });
    console.log(`Set position 0 on ${result.modifiedCount}.`);
  }
  console.log(`Without a status now: ${await col.countDocuments(MISSING)}.`);
};

await runScript("Breakdown status migration", main);
