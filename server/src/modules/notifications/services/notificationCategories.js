// Notification categories: what preferences are set per, and what the
// email channel looks at. Pure.
//   key          stored on each notification (category)
//   label        shown in the preference settings
//   emailDefault email on unless the user turns it off
//   emailLocked  email always on (the user can't turn it off)

export const NOTIFICATION_CATEGORIES = Object.freeze([
  { key: "leave", label: "Leave requests and decisions", emailDefault: true, emailLocked: false },
  { key: "attendance", label: "Attendance issues", emailDefault: true, emailLocked: false },
  { key: "tasks", label: "Tasks and deadlines", emailDefault: true, emailLocked: false },
  { key: "help", label: "Team help requests", emailDefault: true, emailLocked: false },
  { key: "dar", label: "Daily activity reports", emailDefault: true, emailLocked: false },
  { key: "performance", label: "Performance reviews", emailDefault: true, emailLocked: false },
  { key: "payroll", label: "Payroll runs", emailDefault: true, emailLocked: false },
  // The email has no amounts and no attachment, only a link to sign in.
  { key: "payslip", label: "Payslip available", emailDefault: true, emailLocked: true },
  { key: "policies", label: "Policy updates", emailDefault: true, emailLocked: false },
  { key: "announcements", label: "Important announcements", emailDefault: true, emailLocked: false },
  { key: "company", label: "Company profile and DSC", emailDefault: true, emailLocked: false },
  { key: "access", label: "Sensitive access changes", emailDefault: true, emailLocked: false },
  { key: "recognition", label: "Awards given to you", emailDefault: true, emailLocked: false },
  { key: "wishes", label: "Birthday wishes and congratulations from colleagues", emailDefault: false, emailLocked: false },
  { key: "employees", label: "Employee record changes made by employees", emailDefault: false, emailLocked: false },
  { key: "general", label: "Other", emailDefault: false, emailLocked: false },
]);

export const CATEGORY_KEYS = Object.freeze(NOTIFICATION_CATEGORIES.map((c) => c.key));
export const categoryInfo = (key) => NOTIFICATION_CATEGORIES.find((c) => c.key === key) || NOTIFICATION_CATEGORIES.at(-1);

// Category from the notification type (prefix), for new and older records.
const BY_PREFIX = [
  ["LEAVE_", "leave"],
  ["COMP_OFF_", "leave"],
  ["LATE_", "attendance"],
  ["ATTENDANCE_", "attendance"],
  ["TASK_", "tasks"],
  ["HELP_", "help"],
  ["DAR_", "dar"],
  ["PERF_", "performance"],
  ["PAYROLL_", "payroll"],
  ["PAYSLIP_", "payslip"],
  ["POLICY_", "policies"],
  ["ANNOUNCEMENT_", "announcements"],
  ["COMPANY_", "company"],
  ["DSC_", "company"],
  ["ACCESS_", "access"],
  ["AWARD_", "recognition"],
  ["CELEBRATION_", "wishes"],
  ["EMPLOYEE_", "employees"],
];

export const categoryOf = (type) => BY_PREFIX.find(([prefix]) => String(type || "").startsWith(prefix))?.[1] || "general";

// Whether a user wants email for a category. Pure.
//   prefs: { [category]: { email: boolean } } (missing = the default)
export const wantsEmail = (category, prefs = {}) => {
  const info = categoryInfo(category);
  if (info.emailLocked) return true;
  const set = prefs?.[category]?.email;
  return typeof set === "boolean" ? set : info.emailDefault;
};
