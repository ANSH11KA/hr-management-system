// One-off clean-up of smoke-test leftovers on hrms_dev (smoke runs move to a
// local hrms_smoke with npm run smoke:local; this removes what the earlier
// runs on Atlas left behind).
//
//   node --env-file=.env.development.local scripts-dev/cleanSmokeLeftovers.mjs           dry run: counts per collection
//   node --env-file=.env.development.local scripts-dev/cleanSmokeLeftovers.mjs --apply   deletes (asks for the database name)
//
// Refuses any database whose name is not exactly hrms_dev. --apply also
// needs a backup of hrms_dev under C:\hrms-backups made in the last 3 hours
// (npm run backup:db).
//
// Smoke data: users whose email is <key>.<run>@demo.com (run = 5 letters or
// digits), their employees, and companies named "<...> <run> Pvt Ltd" for
// one of those runs; everything that hangs off them; announcements,
// policies, roles and holidays whose title ends in a run id.
// Kept whatever the pattern: the real dev users (KEEP_EMAILS), the real
// companies (KEEP_COMPANIES), dev employees (employeeId DEV...), and the
// audit of access changes (accessaudits, roleaudits), job runs and the
// global settings. Works on raw collections (no models), so it covers
// collections of every branch (e.g. workentries).
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline/promises";
import mongoose from "mongoose";

import "../src/config/dns.js";
import { dbNameFromUri } from "../src/config/dbGuard.js";
import { BACKUP_ROOT } from "../src/config/backupPlan.js";

const DB = "hrms_dev";
const apply = process.argv.includes("--apply");
const KEEP_EMAILS = new Set([
  "hr@demo.com",
  "emp@demo.com",
  "manager@demo.com",
  "probe.mgr@demo.com",
  "page.check.mxbnat6m@example.com",
  "page.check.mxbnb1ru@example.com",
]);
const KEEP_COMPANIES = new Set(["Smoke Test Pvt Ltd", "Nest N Best"]);
const KEEP_COLLECTIONS = ["accessaudits", "roleaudits", "jobruns", "permissions", "leavetypes", "leavepolicysettings", "statutoryrules", "payrollsettings"];
const SMOKE_EMAIL = /^[a-z0-9]+\.([a-z0-9]{5})@demo\.com$/;
const SMOKE_COMPANY = /^.+ ([a-z0-9]{5}) Pvt Ltd$/;
const RUN_SUFFIX = / ([a-z0-9]{5})$/;

// ---- Guards before connecting ----
const uri = process.env.MONGO_URI || "";
if (dbNameFromUri(uri) !== DB || process.env.EXPECTED_DB_NAME !== DB) {
  console.error(`Refusing: this script only runs on the database named exactly "${DB}".`);
  process.exit(1);
}

const recentBackup = () => {
  if (!fs.existsSync(BACKUP_ROOT)) return null;
  const limit = Date.now() - 3 * 60 * 60 * 1000;
  return (
    fs
      .readdirSync(BACKUP_ROOT, { withFileTypes: true })
      .filter((d) => d.isDirectory() && d.name.startsWith(`${DB}-`))
      .map((d) => ({ name: d.name, at: fs.statSync(path.join(BACKUP_ROOT, d.name)).mtimeMs }))
      .filter((d) => d.at >= limit)
      .sort((a, b) => b.at - a.at)[0] || null
  );
};

await mongoose.connect(uri, { serverSelectionTimeoutMS: 15000 });
const db = mongoose.connection.db;
if (db.databaseName !== DB) {
  console.error(`Refusing: connected to "${db.databaseName}", not "${DB}".`);
  await mongoose.disconnect();
  process.exit(1);
}
console.log(`Database: ${db.databaseName}   mode: ${apply ? "APPLY" : "dry run (nothing is deleted)"}`);

const col = (name) => db.collection(name);
const existing = new Set((await db.listCollections({}, { nameOnly: true }).toArray()).map((c) => c.name));
const ids = (docs) => docs.map((d) => d._id);
const $in = (list) => ({ $in: list });

// ---- Phase 1: who and which companies ----
const users = await col("users").find({}, { projection: { email: 1 } }).toArray();
const smokeUsers = users.filter((u) => SMOKE_EMAIL.test(u.email || "") && !KEEP_EMAILS.has(u.email));
const runs = new Set(smokeUsers.map((u) => SMOKE_EMAIL.exec(u.email)[1]));
const companies = await col("companies").find({}, { projection: { name: 1 } }).toArray();
const smokeCompanies = companies.filter((c) => !KEEP_COMPANIES.has(c.name) && SMOKE_COMPANY.test(c.name || "") && runs.has(SMOKE_COMPANY.exec(c.name)[1]));
const patternOnlyCompanies = companies.filter((c) => !KEEP_COMPANIES.has(c.name) && SMOKE_COMPANY.test(c.name || "") && !runs.has(SMOKE_COMPANY.exec(c.name)[1]));
const U = ids(smokeUsers);
const C = ids(smokeCompanies);

const keptUserIds = ids(users.filter((u) => !smokeUsers.includes(u)));
const smokeEmployees = await col("employees")
  .find(
    { $or: [{ user: $in(U) }, { company: $in(C) }], user: { $nin: keptUserIds }, employeeId: { $not: /^DEV/ } },
    { projection: { _id: 1 } }
  )
  .toArray();
const E = ids(smokeEmployees);

const byRunSuffix = async (name, field) =>
  ids((await col(name).find({}, { projection: { [field]: 1 } }).toArray()).filter((d) => RUN_SUFFIX.test(d[field] || "") && runs.has(RUN_SUFFIX.exec(d[field])[1])));

// ---- Phase 2: records others hang off ----
const T = ids(await col("taskassignments").find({ $or: [{ assignedTo: $in(E) }, { assignedBy: $in(U) }] }, { projection: { _id: 1 } }).toArray());
const P = await byRunSuffix("policies", "title");
const A = await byRunSuffix("announcements", "title");
const R = ids((await col("roles").find({ isSystem: { $ne: true } }, { projection: { name: 1 } }).toArray()).filter((r) => RUN_SUFFIX.test(r.name || "") && runs.has(RUN_SUFFIX.exec(r.name)[1])));
const holidayIds = [
  ...new Set(
    [...ids(await col("holidays").find({ company: $in(C) }, { projection: { _id: 1 } }).toArray()), ...(await byRunSuffix("holidays", "name"))].map(String)
  ),
].map((id) => new mongoose.Types.ObjectId(id));
const runIds = ids(await col("payrollruns").find({ company: $in(C) }, { projection: { _id: 1 } }).toArray());
// Awards given to the run's employees, and their audit trail.
const AW = ids(await col("awards").find({ employee: $in(E) }, { projection: { _id: 1 } }).toArray());

// ---- The rules: collection -> filter, children before parents ----
const orFilter = (...parts) => ({ $or: parts });
const rules = [
  ["notifications", orFilter({ recipient: $in(U) }, { employee: $in(E) })],
  ["notificationpreferences", { user: $in(U) }],
  ["announcementreads", orFilter({ announcement: $in(A) }, { employee: $in(E) }, { user: $in(U) })],
  ["policyacknowledgements", orFilter({ policy: $in(P) }, { employee: $in(E) }, { user: $in(U) })],
  ["workentries", orFilter({ task: $in(T) }, { owner: $in(E) })],
  ["teamhelprequests", orFilter({ task: $in(T) }, { requestedBy: $in(E) }, { helper: $in(E) })],
  ["taskassignments", { _id: $in(T) }],
  ["dailyreports", { employee: $in(E) }],
  ["attendanceregularisations", { employee: $in(E) }],
  ["attendances", { employee: $in(E) }],
  ["leavetransactions", { employee: $in(E) }],
  ["leaveaudits", { employee: $in(E) }],
  ["leavebalances", { employee: $in(E) }],
  ["leaverequests", { employee: $in(E) }],
  ["optionalholidaychoices", orFilter({ employee: $in(E) }, { holiday: $in(holidayIds) })],
  ["employeetransfers", { employee: $in(E) }],
  ["exitclearances", orFilter({ employee: $in(E) }, { company: $in(C) })],
  ["performancecyclereviews", orFilter({ employee: $in(E) }, { company: $in(C) })],
  ["payrollentries", orFilter({ run: $in(runIds) }, { employee: $in(E) }, { company: $in(C) })],
  ["payrollcarryovers", orFilter({ employee: $in(E) }, { company: $in(C) })],
  ["payrolltds", orFilter({ employee: $in(E) }, { company: $in(C) })],
  ["payrollruns", { _id: $in(runIds) }],
  ["salaryassignments", orFilter({ employee: $in(E) }, { company: $in(C) })],
  ["salarytemplates", { company: $in(C) }],
  ["salarycomponents", { company: $in(C) }],
  ["employeedrafts", { createdBy: $in(U) }],
  ["celebrationwishes", orFilter({ to: $in(E) }, { from: $in(U) })],
  ["awardaudits", { award: $in(AW) }],
  ["awards", { _id: $in(AW) }],
  ["employees", { _id: $in(E) }],
  ["announcements", { _id: $in(A) }],
  ["policies", { _id: $in(P) }],
  ["roles", { _id: $in(R) }],
  ["holidays", { _id: $in(holidayIds) }],
  ["shifts", { company: $in(C) }],
  ["designations", { company: $in(C) }],
  ["locations", { company: $in(C) }],
  ["departments", { company: $in(C) }],
  ["businessunits", { company: $in(C) }],
  ["companydscs", { company: $in(C) }],
  ["companysignatories", { company: $in(C) }],
  ["companybankaccounts", { company: $in(C) }],
  ["companyauditlogs", { company: $in(C) }],
  ["companies", { _id: $in(C) }],
  ["users", { _id: $in(U) }],
].filter(([name]) => existing.has(name));

// ---- Report ----
console.log(`\nSmoke runs found: ${runs.size}. Users ${U.length} of ${users.length}, employees ${E.length}, companies ${C.length} of ${companies.length}.`);
console.log(`Kept users: ${users.filter((u) => !smokeUsers.includes(u)).map((u) => u.email).join(", ")}`);
console.log(`Kept companies: ${companies.filter((c) => !smokeCompanies.includes(c)).map((c) => c.name).join(", ")}`);
if (patternOnlyCompanies.length) console.log(`Not touched (company name looks like a run, but no user of that run): ${patternOnlyCompanies.map((c) => c.name).join(", ")}`);
console.log(`Kept collections (not touched): ${KEEP_COLLECTIONS.filter((n) => existing.has(n)).join(", ")}\n`);

const plan = [];
for (const [name, filter] of rules) {
  const [match, total] = await Promise.all([col(name).countDocuments(filter), col(name).estimatedDocumentCount()]);
  plan.push({ name, filter, match, total });
}
console.log(`${"collection".padEnd(28)} ${"delete".padStart(7)} ${"of".padStart(7)} ${"left".padStart(7)}`);
for (const p of plan) console.log(`${p.name.padEnd(28)} ${String(p.match).padStart(7)} ${String(p.total).padStart(7)} ${String(p.total - p.match).padStart(7)}`);
const untouched = [...existing].filter((n) => !rules.some(([r]) => r === n)).sort();
console.log(`\nNot in the rules (left as they are): ${untouched.join(", ")}`);
console.log(`Total to delete: ${plan.reduce((s, p) => s + p.match, 0)} documents in ${plan.filter((p) => p.match).length} collections.`);

// What would still point at a deleted person or company afterwards.
const deletedSets = { employee: new Set(E.map(String)), user: new Set(U.map(String)), company: new Set(C.map(String)) };
const checks = [
  ["employees", "manager", "employee"],
  ["taskassignments", "assignedTo", "employee"],
  ["leaverequests", "employee", "employee"],
  ["notifications", "recipient", "user"],
  ["accessaudits", "user", "user"],
  ["roleaudits", "performedBy", "user"],
  ["announcements", "audience.companies", "company"],
  ["policies", "audience.companies", "company"],
  ["holidays", "company", "company"],
];
console.log("\nAfterwards, kept documents that would still point at a deleted record:");
for (const [name, field, kind] of checks) {
  if (!existing.has(name)) continue;
  const rule = plan.find((p) => p.name === name);
  const list = [...deletedSets[kind]].map((id) => new mongoose.Types.ObjectId(id));
  const filter = rule ? { $and: [{ [field]: $in(list) }, { $nor: [rule.filter] }] } : { [field]: $in(list) };
  console.log(`  ${`${name}.${field}`.padEnd(34)} ${await col(name).countDocuments(filter)}`);
}

// Of the documents to delete: any on a kept company, or made by a kept user?
const keptCompanyIds = ids(companies.filter((c) => !smokeCompanies.includes(c)));
const emailById = new Map(users.map((u) => [String(u._id), u.email]));
console.log("\nOf the documents to delete, those on a kept company or created by a kept user:");
let flagged = 0;
for (const p of plan) {
  if (!p.match) continue;
  const onKept = await col(p.name).countDocuments({ $and: [p.filter, { $or: [{ company: $in(keptCompanyIds) }, { "audience.companies": $in(keptCompanyIds) }] }] });
  const byKept = await col(p.name)
    .aggregate([{ $match: { $and: [p.filter, { createdBy: $in(keptUserIds) }] } }, { $group: { _id: "$createdBy", n: { $sum: 1 } } }])
    .toArray();
  if (onKept || byKept.length) {
    flagged += 1;
    const who = byKept.map((g) => `${emailById.get(String(g._id))} ${g.n}`).join(", ");
    console.log(`  ${p.name.padEnd(28)} on a kept company: ${onKept}   created by a kept user: ${who || 0}`);
  }
}
if (!flagged) console.log("  none");

if (!apply) {
  console.log("\nDry run: nothing was deleted. Run with --apply (after npm run backup:db) to delete.");
  await mongoose.disconnect();
  process.exit(0);
}

// ---- Apply ----
const backup = recentBackup();
if (!backup) {
  console.error(`\nRefusing to apply: no backup of ${DB} in ${BACKUP_ROOT} from the last 3 hours. Run npm run backup:db first.`);
  await mongoose.disconnect();
  process.exit(1);
}
console.log(`\nBackup found: ${path.join(BACKUP_ROOT, backup.name)}`);
const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const answer = await rl.question(`This deletes the documents above from "${DB}". Type the database name to continue: `);
rl.close();
if (answer.trim() !== DB) {
  console.log("Cancelled. Nothing was deleted.");
  await mongoose.disconnect();
  process.exit(0);
}
let deleted = 0;
for (const p of plan) {
  if (!p.match) continue;
  const r = await col(p.name).deleteMany(p.filter);
  deleted += r.deletedCount;
  console.log(`  ${p.name.padEnd(28)} deleted ${r.deletedCount}`);
}
console.log(`Deleted ${deleted} documents. Done.`);
await mongoose.disconnect();
