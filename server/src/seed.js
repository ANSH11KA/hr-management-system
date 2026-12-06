// server/src/seed.js
// Resets the database to a clean demo state. DESTRUCTIVE: it deletes every document in
// all five collections, so the old attendance, DAR and leave records can never be left
// pointing at employees that no longer exist.
//
//   npm run seed                 asks you to type the database name before deleting
//   npm run seed -- --yes        skips the question (still prints what it will delete)
//   Development databases only (config/envTarget.js seedRefusal): never production,
//   with no override.
//
// Both demo accounts get a new random password, printed once at the end. Put it in
// DEMO_PASSWORD in .env.development.local for npm run smoke:dev.
import "./config/dns.js";
import "./config/loadEnv.js";
import readline from "node:readline/promises";
import crypto from "node:crypto";
import { dbNameFromUri } from "./config/dbGuard.js";
import { connectDB } from "./config/db.js";
import { finishScript } from "./config/runScript.js";
import { seedRefusal } from "./config/envTarget.js";
import bcrypt from "bcryptjs";
import mongoose from "mongoose";
import User from "./modules/users/models/User.js";
import Employee from "./modules/employees/models/Employee.js";
import Attendance from "./modules/attendance/models/Attendance.js";
import DailyReport from "./modules/daily-reports/models/DailyReport.js";
import LeaveRequest from "./modules/leave/models/LeaveRequest.js";

const args = process.argv.slice(2);
const yes = args.includes("--yes");

// Before connecting: development databases only, no override.
const refusal = seedRefusal(process.env, dbNameFromUri(process.env.MONGO_URI));
if (refusal || args.includes("--force")) {
  console.error(`Refusing to seed. ${refusal || "--force is not supported: the seed never runs against production."}`);
  process.exit(1);
}

// Script connection (config/runScript.js): timeouts instead of hanging. No
// overall time limit (it waits for you to type the database name). Any
// error: message, "Done. Disconnected.", exit code 1.
const seed = async () => {
  await connectDB({ script: true });
  const dbName = mongoose.connection.name;

  // children first, then employees, then users
  const models = [Attendance, DailyReport, LeaveRequest, Employee, User];
  const counts = await Promise.all(models.map(m => m.countDocuments()));
  console.log(`Database: ${dbName}`);
  models.forEach((m, i) => console.log(`  ${m.modelName}: ${counts[i]} documents`));

  if (!yes) {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    const answer = await rl.question(`This deletes ALL of the above from "${dbName}". Type the database name to continue: `);
    rl.close();
    if (answer.trim() !== dbName) {
      console.log("Cancelled. Nothing was deleted.");
      return false;
    }
  }

  await Promise.all(models.map(m => m.deleteMany({})));

  // A new random password for both demo accounts, shown once below.
  const password = `Demo-${crypto.randomBytes(12).toString("base64url")}`;
  const hash = await bcrypt.hash(password, 10);
  const mk = async (name, email, role, employeeId, department) => {
    const u = await User.create({ name, email, role, passwordHash: hash });
    await Employee.create({
      employeeId, user: u._id, department,
     designation: role === "hr" ? "HR Manager" : "Developer",
      joiningDate: new Date("2025-01-15"),
    });
  };
  await mk("Demo HR", "hr@demo.com", "hr", "EMP001", "HR");
  await mk("Demo Employee", "emp@demo.com", "employee", "EMP002", "Engineering");

  console.log("Seeded");
  // Printed once; it isn't stored anywhere else.
  console.log(`Demo password for hr@demo.com and emp@demo.com (shown once): ${password}`);
  console.log("For npm run smoke:dev, put it in .env.development.local as DEMO_PASSWORD=...");
  return true;
};

let seeded = false;
try {
  seeded = await seed();
} catch (error) {
  console.error(`Seed failed: ${error?.message || error}`);
  process.exitCode = 1;
}

if (seeded) {
  await Promise.race([mongoose.disconnect().catch(() => {}), new Promise((resolve) => setTimeout(resolve, 5000).unref())]);
  // Create the default permissions and roles and link the seeded users to them.
  // Runs only after a successful seed. The script connects, upserts, prints
  // "Done. Disconnected." and exits on its own (config/runScript.js).
  await import("./scripts/initializePermissions.js");
} else {
  await finishScript();
}