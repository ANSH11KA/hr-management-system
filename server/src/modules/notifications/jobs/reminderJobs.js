// Reminder jobs. Built and tested, not scheduled: HR runs one by hand
// (POST /notifications/jobs/:job/run, notification.jobs.run); a scheduler
// can call runJob later. Each reminder goes out once (reminderRules.js
// dedupe keys), so running a job twice is harmless. Every run is recorded
// (JobRun).
//
//   dar-reminders      yesterday's DAR: due (before the deadline) or missing
//   task-deadlines     tasks due today / tomorrow, and overdue ones, to the
//                      assignee and helpers
//   policy-acks        published policies in effect whose current version
//                      an employee in the audience hasn't acknowledged
//   announcements-due  important announcements that went live since they
//                      were published (scheduled ones)
import Employee from "../../employees/models/Employee.js";
import TaskAssignment from "../../tasks/models/TaskAssignment.js";
import Policy from "../../policies/models/Policy.js";
import PolicyAcknowledgement from "../../policies/models/PolicyAcknowledgement.js";
import JobRun from "../models/JobRun.js";
import { ACTIVE_EMPLOYMENT, audienceEmployees } from "../../employees/services/audienceEmployees.js";
import { findUsersWithPermission } from "../../users/services/permissionService.js";
import { loadDayStatuses } from "../../daily-reports/services/darStatusService.js";
import { notifyDueAnnouncements } from "../../announcements/services/announcementService.js";
import { currentVersionOf, inEffect } from "../../policies/services/policyRules.js";
import { notifyOnce } from "../services/notify.js";
import { addDays } from "../../../shared/utils/rules.js";
import { todayStr } from "../../../shared/utils/time.js";
import { darReminder, darReminderKind, policyReminder, policyReminderBucket, taskReminder, taskReminderKind } from "./reminderRules.js";

const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const idOf = (value) => String(value?._id ?? value ?? "");
const activeUser = (employee) => employee?.user && employee.user.isActive !== false;

// Sends each reminder at most once (recipient + dedupe key). Returns how
// many were new.
export const sendOnce = async (reminders) => {
  let sent = 0;
  for (const reminder of reminders) {
    const { created } = await notifyOnce({ recipient: reminder.recipient, dedupeKey: reminder.dedupeKey }, reminder);
    if (created) sent += 1;
  }
  return sent;
};

// --------------------------------------------------
// The jobs (deps: replaced by tests)
// --------------------------------------------------

export const jobDeps = { sendOnce: (list) => sendOnce(list) };

export const darReminders = async ({ now = new Date() } = {}) => {
  const date = addDays(todayStr(now), -1);
  const holders = await findUsersWithPermission("dar.create", { limit: 10000 });
  if (!holders.length) return { date, checked: 0, sent: 0 };
  const employees = await Employee.find({ user: { $in: holders }, employmentStatus: { $in: ACTIVE_EMPLOYMENT } })
    .select("user company locationId joiningDate employment.lastWorkingDate")
    .populate("user", "isActive")
    .lean();
  const withLogin = employees.filter(activeUser);
  const statuses = await loadDayStatuses(withLogin, { from: date, to: date, now });
  const reminders = [];
  for (const employee of withLogin) {
    const day = statuses.get(idOf(employee._id))?.[0];
    const kind = day && darReminderKind(day.status);
    if (kind) reminders.push(darReminder({ userId: employee.user._id, employeeId: employee._id, date, kind, deadline: day.deadline }));
  }
  return { date, checked: withLogin.length, reminders: reminders.length, sent: await jobDeps.sendOnce(reminders) };
};

export const taskDeadlines = async ({ now = new Date() } = {}) => {
  const today = todayStr(now);
  // Not completed and due by the end of tomorrow (IST).
  const assignments = await TaskAssignment.find({ status: { $ne: "Completed" }, dueDate: { $lt: new Date(`${addDays(today, 2)}T00:00:00+05:30`) } })
    .select("title status dueDate assignedTo helpers.employee")
    .limit(5000)
    .lean();
  const employeeIds = [...new Set(assignments.flatMap((a) => [idOf(a.assignedTo), ...(a.helpers || []).map((h) => idOf(h.employee))]).filter(Boolean))];
  const people = employeeIds.length
    ? await Employee.find({ _id: { $in: employeeIds }, employmentStatus: { $in: ACTIVE_EMPLOYMENT } }).select("user").populate("user", "isActive").lean()
    : [];
  const userOf = new Map(people.filter(activeUser).map((e) => [idOf(e._id), e.user._id]));
  const reminders = [];
  for (const assignment of assignments) {
    const kind = taskReminderKind(assignment, today);
    if (!kind) continue;
    const users = new Set([idOf(assignment.assignedTo), ...(assignment.helpers || []).map((h) => idOf(h.employee))].map((id) => userOf.get(id)).filter(Boolean).map(String));
    for (const userId of users) reminders.push(taskReminder({ assignment, userId, kind, today }));
  }
  return { checked: assignments.length, reminders: reminders.length, sent: await jobDeps.sendOnce(reminders) };
};

export const policyAcks = async ({ now = new Date() } = {}) => {
  const policies = (await Policy.find({ status: "Published" }).select("title status version publishedAt effectiveDate audience").lean()).filter((p) => inEffect(p, now));
  const reminders = [];
  for (const policy of policies) {
    const version = currentVersionOf(policy);
    const bucket = policyReminderBucket(policy, now);
    if (!version || bucket === null) continue;
    const [employees, acks] = await Promise.all([
      audienceEmployees(policy.audience),
      PolicyAcknowledgement.find({ policy: policy._id, version }).select("employee").lean(),
    ]);
    const done = new Set(acks.map((a) => idOf(a.employee)));
    for (const employee of employees) {
      if (!activeUser(employee) || done.has(idOf(employee._id))) continue;
      reminders.push(policyReminder({ policy, version, userId: employee.user._id, bucket }));
    }
  }
  return { checked: policies.length, reminders: reminders.length, sent: await jobDeps.sendOnce(reminders) };
};

export const announcementsDue = async ({ now = new Date() } = {}) => {
  const { checked, notified } = await notifyDueAnnouncements({ now });
  return { checked, sent: notified };
};

export const JOBS = Object.freeze({
  "dar-reminders": { label: "DAR reminders (yesterday's report due or missing)", run: darReminders },
  "task-deadlines": { label: "Task deadlines (due today or tomorrow, overdue)", run: taskDeadlines },
  "policy-acks": { label: "Policies not yet acknowledged", run: policyAcks },
  "announcements-due": { label: "Important announcements that went live", run: announcementsDue },
});

// Runs one job and records the run. by: the user who started it.
export const runJob = async (job, { by = null, now = new Date() } = {}) => {
  const entry = JOBS[job];
  if (!entry) throw fail(404, `Unknown job. Jobs: ${Object.keys(JOBS).join(", ")}.`);
  const run = await JobRun.create({ job, startedAt: new Date(), by });
  try {
    const result = await entry.run({ now });
    await JobRun.updateOne({ _id: run._id }, { $set: { status: "done", finishedAt: new Date(), result } });
    return { job, runId: run._id, result };
  } catch (error) {
    await JobRun.updateOne({ _id: run._id }, { $set: { status: "failed", finishedAt: new Date(), error: String(error.message || error).slice(0, 500) } });
    throw error;
  }
};

// Each job with its last runs.
export const listJobs = async () => {
  const runs = await JobRun.find({}).sort({ startedAt: -1 }).limit(100).populate("by", "name").lean();
  return Object.entries(JOBS).map(([key, { label }]) => ({ key, label, scheduled: false, lastRuns: runs.filter((r) => r.job === key).slice(0, 5) }));
};
