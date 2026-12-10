// Dev data on hrms_dev only: two employees reporting to manager@demo.com,
// with no way to sign in, and check-ins on the past 5 working days, so the
// manager's views (Home, Team attendance) show something.
//
//   node --env-file=.env.development.local scripts-dev/addDevTeam.mjs           dry run
//   node --env-file=.env.development.local scripts-dev/addDevTeam.mjs --apply   writes
//
// No login: each has a User (Employee.user is required) whose password is a
// random value nobody knows (the same as Create employee before the invite)
// and no invite. employeeId DEV001/DEV002 (kept by cleanSmokeLeftovers.mjs).
// Safe to run again: existing employees and days are left as they are.
import mongoose from "mongoose";

import "../src/config/dns.js";
import { dbNameFromUri } from "../src/config/dbGuard.js";
import { RULES, addDays, isWeeklyOff } from "../src/shared/utils/rules.js";
import { todayStr } from "../src/shared/utils/time.js";
import User from "../src/modules/users/models/User.js";
import Role from "../src/modules/users/models/Role.js";
import Employee from "../src/modules/employees/models/Employee.js";
import Attendance from "../src/modules/attendance/models/Attendance.js";
import Holiday from "../src/modules/attendance/models/Holiday.js";
import { unusablePasswordHash } from "../src/modules/users/services/inviteService.js";

const DB = "hrms_dev";
const apply = process.argv.includes("--apply");
const MANAGER_EMAIL = "manager@demo.com";
const PEOPLE = [
  { employeeId: "DEV001", name: "Dev Team One", email: "dev-team-1@demo.com", checkIn: "09:22", checkOut: "18:41" },
  { employeeId: "DEV002", name: "Dev Team Two", email: "dev-team-2@demo.com", checkIn: "09:38", checkOut: "18:34" },
];
const LUNCH_MINUTES = 40;

if (dbNameFromUri(process.env.MONGO_URI || "") !== DB || process.env.EXPECTED_DB_NAME !== DB) {
  console.error(`Refusing: this script only runs on the database named exactly "${DB}".`);
  process.exit(1);
}
await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 15000 });
if (mongoose.connection.name !== DB) {
  console.error(`Refusing: connected to "${mongoose.connection.name}".`);
  await mongoose.disconnect();
  process.exit(1);
}
console.log(`Database: ${mongoose.connection.name}   mode: ${apply ? "APPLY" : "dry run (nothing is written)"}`);

const managerUser = await User.findOne({ email: MANAGER_EMAIL }).select("_id").lean();
const manager = managerUser && (await Employee.findOne({ user: managerUser._id }).select("_id employeeId department company").lean());
if (!manager) {
  console.error(`${MANAGER_EMAIL} has no employee record. Nothing done.`);
  await mongoose.disconnect();
  process.exit(1);
}
console.log(`Manager: ${MANAGER_EMAIL} (${manager.employeeId}, ${manager.department})`);

// The past 5 working days before today (IST), skipping weekly offs and
// holidays that apply to everyone or to the manager's company.
const holidayDates = new Set(
  (await Holiday.find({ $or: [{ company: null }, { company: manager.company }] }).select("date").lean()).map((h) => String(h.date).slice(0, 10))
);
const days = [];
for (let d = addDays(todayStr(), -1); days.length < 5; d = addDays(d, -1)) {
  if (!isWeeklyOff(d) && !holidayDates.has(d)) days.push(d);
}
days.reverse();
console.log(`Days: ${days.join(", ")} (weekly off: ${RULES.WEEKLY_OFF_DAYS.join(",")}; Sunday = 0)`);

const at = (date, hhmm) => new Date(`${date}T${hhmm}:00+05:30`);
const minutes = (a, b) => Math.round((b - a) / 60000);
const employeeRole = await Role.findOne({ code: "employee" }).select("_id").lean();

for (const p of PEOPLE) {
  let employee = await Employee.findOne({ employeeId: p.employeeId }).select("_id manager").lean();
  if (employee) {
    console.log(`${p.employeeId} ${p.name}: exists${String(employee.manager) === String(manager._id) ? ", reports to the manager" : " (reports to someone else: not changed)"}`);
  } else {
    if (await User.exists({ email: p.email })) throw new Error(`${p.email} already exists without ${p.employeeId}. Nothing more done.`);
    console.log(`${p.employeeId} ${p.name}: create user ${p.email} (no password anyone knows, no invite) and employee, manager ${manager.employeeId}`);
    if (apply) {
      const user = await User.create({ name: p.name, email: p.email, role: "employee", roles: employeeRole ? [employeeRole._id] : [], passwordHash: await unusablePasswordHash() });
      const created = await Employee.create({
        employeeId: p.employeeId,
        user: user._id,
        department: manager.department || "Engineering",
        designation: "Developer",
        joiningDate: new Date("2025-01-15"),
        manager: manager._id,
        company: manager.company || null,
      });
      employee = { _id: created._id };
    }
  }
  for (const date of days) {
    const existing = employee && (await Attendance.exists({ employee: employee._id, date }));
    const checkInAt = at(date, p.checkIn);
    const checkOutAt = at(date, p.checkOut);
    const lunchOutAt = at(date, "13:30");
    const lunchInAt = new Date(lunchOutAt.getTime() + LUNCH_MINUTES * 60000);
    const total = minutes(checkInAt, checkOutAt);
    const late = minutes(at(date, "00:00"), checkInAt) > RULES.LATE_AFTER_MINUTES;
    console.log(`   ${date}: ${existing ? "exists, left as it is" : `in ${p.checkIn}, lunch ${LUNCH_MINUTES} min, out ${p.checkOut}, ${((total - LUNCH_MINUTES) / 60).toFixed(1)} h${late ? ", late" : ""}`}`);
    if (apply && !existing) {
      await Attendance.create({
        employee: employee._id,
        date,
        checkInAt,
        lunchOutAt,
        lunchInAt,
        lunchMinutes: LUNCH_MINUTES,
        checkOutAt,
        totalMinutes: total,
        workingMinutes: total - LUNCH_MINUTES,
        isLate: late,
        status: late ? "Late" : "Present",
      });
    }
  }
}

if (apply) {
  const team = await Employee.countDocuments({ manager: manager._id });
  console.log(`Done. ${MANAGER_EMAIL} now has ${team} direct report(s).`);
} else console.log("Dry run: nothing was written. Run with --apply to write.");
await mongoose.disconnect();
