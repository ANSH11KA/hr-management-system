// Speed check of the Home dashboard endpoints (docs/HOME_DASHBOARD.md,
// part E) on a LOCAL MongoDB only. Never Atlas: the database is
// hrms_perf on 127.0.0.1 / localhost, and nothing else is accepted. No env
// file is loaded.
//
//   node scripts-dev/perfHomeDashboard.mjs            # fill hrms_perf if empty, then time
//   node scripts-dev/perfHomeDashboard.mjs --reset    # empty hrms_perf first
//   PERF_MONGO_URI=mongodb://127.0.0.1:27017/hrms_perf?directConnection=true
//
// Generated data: 2,000 employees in 20 departments; a manager with 210
// reports in two levels; 90 days of attendance (Sundays off); approved
// leave; 6,000 tasks; 300 announcements; holidays. Then times
// buildOverview (organisation and team, uncached and cached) and
// buildCalendar, and shows the plan of the main queries.
import mongoose from "mongoose";

import Attendance from "../src/modules/attendance/models/Attendance.js";
import Holiday from "../src/modules/attendance/models/Holiday.js";
import LeaveRequest from "../src/modules/leave/models/LeaveRequest.js";
import Employee from "../src/modules/employees/models/Employee.js";
import TaskAssignment from "../src/modules/tasks/models/TaskAssignment.js";
import Announcement from "../src/modules/announcements/models/Announcement.js";
import { buildCalendar, buildOverview, clearOverviewCache } from "../src/modules/dashboard/services/overview.js";
import { todayStr } from "../src/shared/utils/time.js";

const URI = process.env.PERF_MONGO_URI || "mongodb://127.0.0.1:27017/hrms_perf?directConnection=true";
const url = new URL(URI.replace(/^mongodb(\+srv)?:/, "http:"));
if (!/^mongodb:/.test(URI) || !["127.0.0.1", "localhost"].includes(url.hostname) || url.pathname !== "/hrms_perf") {
  console.error("Refused: only mongodb://127.0.0.1 or localhost, database hrms_perf.");
  process.exit(1);
}

const EMPLOYEES = 2000;
const DEPARTMENTS = 20;
const DAYS = 90;
const TASKS = 6000;
const ANNOUNCEMENTS = 300;

const today = todayStr();
const addDays = (date, n) => {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const isSunday = (date) => new Date(`${date}T12:00:00Z`).getUTCDay() === 0;
const ist = (date, hhmm) => new Date(`${date}T${hhmm}:00+05:30`);
// Repeatable pseudo-random numbers.
let seed = 42;
const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const pick = (list) => list[Math.floor(rand() * list.length)];

const fill = async () => {
  const id = () => new mongoose.Types.ObjectId();
  const departments = Array.from({ length: DEPARTMENTS }, (_, i) => `Department ${String(i + 1).padStart(2, "0")}`);

  // A manager with 10 leads, each with 20 reports (210 in all); everyone
  // else reports to nobody in particular.
  const manager = { _id: id(), employeeId: "PERF0000", employmentStatus: "active", department: departments[0], personal: { firstName: "Perf", lastName: "Manager" }, manager: null, joiningDate: new Date("2020-01-01") };
  const employees = [manager];
  for (let lead = 0; lead < 10; lead += 1) {
    const l = { _id: id(), employeeId: `PERFL${lead}`, employmentStatus: "active", department: departments[lead % DEPARTMENTS], personal: { firstName: "Lead", lastName: String(lead) }, manager: manager._id, joiningDate: new Date("2021-01-01") };
    employees.push(l);
    for (let r = 0; r < 20; r += 1) {
      employees.push({ _id: id(), employeeId: `PERFR${lead}-${r}`, employmentStatus: "active", department: l.department, personal: { firstName: "Report", lastName: `${lead}-${r}` }, manager: l._id, joiningDate: new Date("2022-01-01") });
    }
  }
  while (employees.length < EMPLOYEES) {
    const n = employees.length;
    employees.push({ _id: id(), employeeId: `PERF${n}`, employmentStatus: rand() < 0.95 ? "active" : "exited", department: pick(departments), personal: { firstName: "Person", lastName: String(n) }, manager: null, joiningDate: new Date("2022-06-01") });
  }
  for (const e of employees) e.user = id(); // unique per employee, as in real data
  await Employee.collection.insertMany(employees);

  const attendance = [];
  for (let back = DAYS; back >= 0; back -= 1) {
    const date = addDays(today, -back);
    if (isSunday(date)) continue;
    for (const e of employees) {
      if (e.employmentStatus !== "active" || rand() < 0.08) continue; // absent or on leave
      const late = rand() < 0.12;
      const minutes = 420 + Math.floor(rand() * 120);
      attendance.push({
        employee: e._id,
        date,
        status: late ? "Late" : "Present",
        isLate: late,
        checkInAt: ist(date, late ? "10:20" : "09:25"),
        checkOutAt: back === 0 ? null : ist(date, "18:30"),
        workingMinutes: back === 0 ? 0 : minutes,
      });
    }
  }
  for (let i = 0; i < attendance.length; i += 20000) await Attendance.collection.insertMany(attendance.slice(i, i + 20000), { ordered: false });

  const leaves = Array.from({ length: 1500 }, () => {
    const start = addDays(today, Math.floor(rand() * 120) - 90);
    return { employee: pick(employees)._id, status: pick(["Approved", "Approved", "Pending", "Rejected"]), startDate: ist(start, "00:00"), endDate: ist(addDays(start, Math.floor(rand() * 3)), "00:00"), leaveType: "Casual" };
  });
  await LeaveRequest.collection.insertMany(leaves);

  const tasks = Array.from({ length: TASKS }, (_, i) => ({
    title: `Perf task ${i}`,
    assignedTo: pick(employees)._id,
    isActive: rand() < 0.95,
    priority: pick(["Low", "Medium", "Medium", "High", "Urgent"]),
    status: pick(["Pending", "In Progress", "On Hold", "Completed", "Completed"]),
    dueDate: ist(addDays(today, Math.floor(rand() * 120) - 60), "18:00"),
  }));
  await TaskAssignment.collection.insertMany(tasks);

  const announcements = Array.from({ length: ANNOUNCEMENTS }, (_, i) => {
    const date = addDays(today, Math.floor(rand() * 120) - 90);
    const scheduled = rand() < 0.1;
    return { title: `Perf announcement ${i}`, status: "Published", priority: pick(["Normal", "Normal", "Urgent"]), audience: { type: "all" }, publishAt: scheduled ? ist(addDays(today, 5), "10:00") : null, publishedAt: ist(date, "10:00"), createdAt: ist(date, "09:00") };
  });
  await Announcement.collection.insertMany(announcements);

  const holidays = Array.from({ length: 12 }, (_, i) => ({ name: `Perf holiday ${i}`, date: addDays(today, i * 10 - 80), isActive: true, company: null }));
  await Holiday.collection.insertMany(holidays);

  return { manager: manager._id, counts: { employees: employees.length, attendance: attendance.length, leaves: leaves.length, tasks: tasks.length, announcements: announcements.length, holidays: holidays.length } };
};

const median = (list) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];
const time = async (label, fn, runs = 7, { uncached = true } = {}) => {
  const ms = [];
  for (let i = 0; i < runs; i += 1) {
    if (uncached) clearOverviewCache();
    const t = performance.now();
    await fn();
    ms.push(performance.now() - t);
  }
  console.log(`${label.padEnd(46)} median ${median(ms).toFixed(1).padStart(7)} ms   max ${Math.max(...ms).toFixed(1).padStart(7)} ms   (${runs} runs)`);
  return median(ms);
};

const planOf = async (label, cursor) => {
  const plan = await cursor.explain("executionStats");
  const stages = JSON.stringify(plan.queryPlanner.winningPlan).match(/"stage":"[A-Z_]+"/g)?.map((s) => s.slice(9, -1)) || [];
  const index = JSON.stringify(plan.queryPlanner.winningPlan).match(/"indexName":"([^"]+)"/)?.[1] || "none";
  const st = plan.executionStats;
  console.log(`${label.padEnd(30)} ${stages.includes("COLLSCAN") ? "COLLSCAN" : "IXSCAN"} ${index}; examined ${st.totalDocsExamined} docs, returned ${st.nReturned}`);
};

const main = async () => {
  await mongoose.connect(URI, { serverSelectionTimeoutMS: 5000 });
  const name = mongoose.connection.db.databaseName;
  console.log(`Database: ${name} on ${url.hostname} (local only)`);
  if (name !== "hrms_perf") throw new Error("Not hrms_perf.");

  if (process.argv.includes("--reset")) {
    await mongoose.connection.db.dropDatabase();
    console.log("hrms_perf emptied.");
  }
  let manager;
  if (!(await Employee.collection.countDocuments())) {
    console.log("Filling hrms_perf…");
    const t = performance.now();
    const filled = await fill();
    manager = filled.manager;
    console.log(`Filled in ${((performance.now() - t) / 1000).toFixed(1)} s:`, filled.counts);
  } else {
    manager = (await Employee.collection.findOne({ employeeId: "PERF0000" }))._id;
    console.log("hrms_perf already filled; reusing it (--reset to start again).");
  }
  for (const model of [Employee, Attendance, LeaveRequest, TaskAssignment, Announcement, Holiday]) await model.syncIndexes();

  const org = ["dashboard.read", "attendance.org.read", "task_assignment.org.read", "announcement.manage"];
  const team = ["dashboard.read", "attendance.team.read", "task_assignment.team.read", "announcement.read"];
  const managerDoc = { _id: manager, company: null };
  const past = addDays(today, isSunday(addDays(today, -3)) ? -4 : -3);

  console.log("\nTimings (no network, no HTTP; the service functions themselves):");
  await time("overview, organisation, today, uncached", () => buildOverview({ permissions: org, employee: null, date: today }));
  await time("overview, organisation, past day, uncached", () => buildOverview({ permissions: org, employee: null, date: past }));
  await buildOverview({ permissions: org, employee: null, date: today });
  await time("overview, organisation, today, cached", () => buildOverview({ permissions: org, employee: null, date: today }), 7, { uncached: false });
  await time("overview, team of 210, today", () => buildOverview({ permissions: team, employee: managerDoc, date: today }));
  await time("calendar, organisation, this month", () => buildCalendar({ permissions: org, employee: null, month: today.slice(0, 7) }));
  await time("calendar, team of 210, this month", () => buildCalendar({ permissions: team, employee: managerDoc, month: today.slice(0, 7) }));

  console.log("\nQuery plans:");
  const ids = (await Employee.find({ employmentStatus: { $in: ["active", "probation"] } }).select("_id").lean()).map((e) => e._id);
  await planOf("attendance of the day", Attendance.find({ date: today, employee: { $in: ids } }).select("employee status checkInAt isLate"));
  await planOf("important tasks due", TaskAssignment.find({ isActive: true, priority: { $in: ["High", "Urgent"] }, status: { $ne: "Completed" }, dueDate: { $lt: ist(addDays(today, 1), "00:00") } }).select("priority status dueDate isActive"));
  await planOf("announcements of the month", Announcement.find({ status: "Published", publishAt: null, publishedAt: { $gte: ist(`${today.slice(0, 7)}-01`, "00:00") } }));
  await planOf("approved leave on the day", LeaveRequest.find({ status: "Approved", employee: { $in: ids }, startDate: { $lt: ist(addDays(today, 1), "00:00") }, endDate: { $gte: ist(today, "00:00") } }));
};

main()
  .catch((err) => {
    console.error(err.message);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
