// Reminder rules. Pure (no database).
//
// Each reminder carries a dedupe key, so a job can run any number of times
// (by hand today, by a scheduler later) and still remind once:
//   DAR       yesterday's DAR, once while due (before the deadline) and
//             once when missing (after it)
//   tasks     once when due today or tomorrow, once when overdue, per due
//             date (a new due date can remind again)
//   policies  a version not acknowledged after POLICY_GRACE_DAYS, then at
//             most every POLICY_EVERY_DAYS
import { addDays } from "../../../shared/utils/rules.js";

export const POLICY_GRACE_DAYS = 2;
export const POLICY_EVERY_DAYS = 7;
const DAY_MS = 86400000;

// IST calendar day of a Date.
export const istDay = (date) => new Date(new Date(date).getTime() + 5.5 * 3600000).toISOString().slice(0, 10);

// dayStatus (darRules): "due" / "draft" before the deadline, "missing"
// after it. Others need no reminder.
export const darReminderKind = (status) => (status === "due" || status === "draft" ? "due" : status === "missing" ? "missing" : null);

export const darReminder = ({ userId, employeeId, date, kind, deadline }) => {
  const time = new Date(deadline).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" });
  return {
    recipientRole: "user",
    recipient: userId,
    employee: employeeId,
    type: kind === "due" ? "DAR_REMINDER_DUE" : "DAR_REMINDER_MISSING",
    title: kind === "due" ? "Daily report due" : "Daily report missing",
    message: kind === "due" ? `Your daily report for ${date} is due by ${time} today.` : `Your daily report for ${date} wasn't submitted by the deadline. Please submit it now.`,
    link: "/reports?tab=mine",
    dedupeKey: `dar:${date}:${kind}`,
  };
};

// "due_soon" (due today or tomorrow), "overdue" (due before today), or null.
export const taskReminderKind = (assignment, today) => {
  if (!assignment?.dueDate || assignment.status === "Completed") return null;
  const due = istDay(assignment.dueDate);
  if (due < today) return "overdue";
  if (due === today || due === addDays(today, 1)) return "due_soon";
  return null;
};

export const taskReminder = ({ assignment, userId, kind, today }) => {
  const due = istDay(assignment.dueDate);
  const when = due === today ? "today" : due < today ? `on ${due}` : "tomorrow";
  return {
    recipientRole: "user",
    recipient: userId,
    taskAssignment: assignment._id,
    type: kind === "overdue" ? "TASK_OVERDUE" : "TASK_DUE_SOON",
    title: kind === "overdue" ? "Task overdue" : "Task due soon",
    message: kind === "overdue" ? `"${assignment.title}" was due ${when} and isn't completed.` : `"${assignment.title}" is due ${when}.`,
    link: `/tasks?task=${assignment._id}`,
    dedupeKey: `task:${assignment._id}:${due}:${kind}`,
  };
};

// Which reminder window a policy version is in (null: too soon). From the
// later of its publication and its effective date.
export const policyReminderBucket = ({ publishedAt, effectiveDate }, now, { graceDays = POLICY_GRACE_DAYS, everyDays = POLICY_EVERY_DAYS } = {}) => {
  const from = Math.max(new Date(publishedAt || 0).getTime(), effectiveDate ? new Date(effectiveDate).getTime() : 0);
  if (!from) return null;
  const days = Math.floor((new Date(now).getTime() - from) / DAY_MS);
  if (days < graceDays) return null;
  return Math.floor((days - graceDays) / everyDays);
};

export const policyReminder = ({ policy, version, userId, bucket }) => ({
  recipientRole: "user",
  recipient: userId,
  type: "POLICY_ACK_REMINDER",
  title: "Policy to acknowledge",
  message: `Please read and acknowledge "${policy.title}" (version ${version}).`,
  link: `/company-policies?policy=${policy._id}`,
  dedupeKey: `policy:${policy._id}:v${version}:${bucket}`,
});
