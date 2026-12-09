// One-off migration: old one-level task steps -> work breakdown entries
// (docs/WORK_BREAKDOWN.md, D1). Run once per database after the deploy
// that brings the work breakdown; running it again only adds steps not
// converted yet.
//   npm run migrate:task-steps -- --dry-run
//   npm run migrate:task-steps
//   npm run prod -- src/scripts/migrateTaskStepsToWorkEntries.js --dry-run
//
// Each step becomes one top-level entry under its task (rules in
// modules/work-breakdown/services/legacySteps.js), keeping the step's full
// original content. The old steps stay on the task untouched; converted
// ones no longer show under "Earlier steps". Prints counts and ids only,
// never what was typed.
import "../config/dns.js";
import "../config/loadEnv.js";
import { runScript } from "../config/runScript.js";
import TaskAssignment from "../modules/tasks/models/TaskAssignment.js";
import Employee from "../modules/employees/models/Employee.js";
import WorkEntry from "../modules/work-breakdown/models/WorkEntry.js";
import { stepToEntry } from "../modules/work-breakdown/services/legacySteps.js";

const dryRun = process.argv.includes("--dry-run");

const main = async () => {
  const tasks = await TaskAssignment.find({ "breakdown.0": { $exists: true } }).select("assignedTo breakdown createdAt").lean();
  const stepCount = tasks.reduce((sum, task) => sum + task.breakdown.length, 0);
  console.log(`${dryRun ? "[dry run] " : ""}Tasks with old steps: ${tasks.length}; steps: ${stepCount}.`);
  if (!tasks.length) return;

  const owners = await Employee.find({ _id: { $in: [...new Set(tasks.map((t) => String(t.assignedTo)))] } }).select("user").lean();
  const userOf = new Map(owners.map((e) => [String(e._id), e.user || null]));
  const done = new Set(
    (await WorkEntry.find({ "legacyStep.step": { $exists: true } }).select("legacyStep.step").lean()).map((e) => String(e.legacyStep.step))
  );

  const toCreate = [];
  const skipped = [];
  let already = 0;
  for (const task of tasks) {
    task.breakdown.forEach((step, index) => {
      if (done.has(String(step._id))) {
        already += 1;
        return;
      }
      const result = stepToEntry(task, step, index, { ownerUserId: userOf.get(String(task.assignedTo)) });
      if (result.skip) skipped.push(`task ${task._id} step ${index + 1}: ${result.skip}`);
      else toCreate.push(result.entry);
    });
  }

  console.log(`Already converted: ${already}. To convert: ${toCreate.length}. Skipped: ${skipped.length}.`);
  for (const line of skipped) console.log(`  skipped ${line} (stays under "Earlier steps")`);

  if (dryRun) {
    console.log(`[dry run] would create ${toCreate.length} entr${toCreate.length === 1 ? "y" : "ies"}. Nothing was written.`);
    return;
  }
  if (!toCreate.length) return;
  await WorkEntry.syncIndexes();
  const created = await WorkEntry.insertMany(toCreate, { ordered: false });
  console.log(`Created ${created.length} entr${created.length === 1 ? "y" : "ies"}.`);
};

await runScript("Task steps migration", main);
