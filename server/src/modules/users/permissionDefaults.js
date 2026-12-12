// Default permission catalogue and default role permissions.
//
// Used by scripts/initializePermissions.js (writes Permission and Role
// documents) and by permissionService as a fallback for a user whose
// legacy role (User.role) has no Role document yet, e.g. before
// `npm run init:permissions` has run in an environment. Once the Role
// document exists, it alone decides (an inactive role grants nothing).
//
// These are action permissions; data scope is enforced separately.
// The default lists keep the behaviour the routes had when they checked
// roles, except that HR users, who are employees too, keep their own
// attendance, regularisation requests and leave.

export const PERMISSION_DEFINITIONS = Object.freeze([
  // Dashboard
  ["Dashboard - View", "dashboard.read", "dashboard", "read"],

  // Employees
  ["View employees", "employee.read", "employees", "read"],
  ["Create employees", "employee.create", "employees", "create"],
  ["Update employees", "employee.update", "employees", "update"],
  ["Deactivate employees", "employee.deactivate", "employees", "deactivate"],
  ["View own profile", "employee.profile.read", "employees", "profile"],
  ["Download employee documents", "employee.documents.read", "employees", "documents_read"],
  ["Manage employment lifecycle", "employee.lifecycle.manage", "employees", "lifecycle_manage"],
  ["Correct an employee's organization record", "employee.correct", "employees", "correct"],
  ["Manage exit clearance", "employee.clearance.manage", "employees", "clearance_manage"],

  // Attendance
  ["Check in", "attendance.check_in", "attendance", "check_in"],
  ["Check out", "attendance.check_out", "attendance", "check_out"],
  ["Manage lunch attendance", "attendance.lunch", "attendance", "lunch"],
  ["View own attendance", "attendance.own.read", "attendance", "own_read"],
  ["View team attendance", "attendance.team.read", "attendance", "team_read"],
  ["View organization attendance", "attendance.org.read", "attendance", "org_read"],
  ["Request attendance regularisation", "attendance.regularise", "attendance", "regularise"],
  ["Review attendance regularisation", "attendance.regularisation.review", "attendance", "regularisation_review"],
  ["Enter attendance for an employee", "attendance.manual_entry", "attendance", "manual_entry"],

  // Holidays and shifts
  ["View holidays", "holiday.read", "holidays", "read"],
  ["Manage holidays", "holiday.manage", "holidays", "manage"],
  ["Manage shifts", "shift.manage", "shifts", "manage"],

  // Tasks
  ["View tasks", "task.read", "tasks", "read"],
  ["Manage task templates", "task.manage", "tasks", "manage"],
  ["Create task assignments", "task_assignment.create", "tasks", "assignment_create"],
  ["Assign tasks to others", "task_assignment.assign", "tasks", "assignment_assign"],
  ["View task assignments", "task_assignment.read", "tasks", "assignment_read"],
  ["View team task assignments", "task_assignment.team.read", "tasks", "assignment_team_read"],
  ["View organization task assignments", "task_assignment.org.read", "tasks", "assignment_org_read"],
  ["Update task progress", "task_assignment.progress", "tasks", "progress"],
  ["Review task progress", "task_assignment.review", "tasks", "review"],

  // Team help
  ["View help requests", "help_request.read", "team_help", "read"],
  ["Create help requests", "help_request.create", "team_help", "create"],
  ["Respond to help requests", "help_request.respond", "team_help", "respond"],
  ["Manage help requests", "help_request.manage", "team_help", "manage"],
  ["View organization help requests", "help_request.org.read", "team_help", "org_read"],

  // Daily activity reports
  ["Create daily reports", "dar.create", "reports", "create"],
  ["Update own daily reports", "dar.update", "reports", "update"],
  ["View own daily reports", "dar.own.read", "reports", "own_read"],
  ["View team daily reports", "dar.team.read", "reports", "team_read"],
  ["View organization daily reports", "dar.org.read", "reports", "org_read"],
  ["Review daily reports", "dar.review", "reports", "review"],

  // Work breakdown (docs/WORK_BREAKDOWN.md): entries under a task or a
  // daily-report line. Reading follows the task and DAR read permissions.
  ["Add own work breakdown entries", "work_breakdown.write", "work_breakdown", "write"],
  ["Add manager remarks to work breakdown entries", "work_breakdown.remark", "work_breakdown", "remark"],

  // Leave
  ["Apply for leave", "leave.apply", "leaves", "apply"],
  ["View own leaves", "leave.own.read", "leaves", "own_read"],
  ["View team leaves", "leave.team.read", "leaves", "team_read"],
  ["View organization leaves", "leave.org.read", "leaves", "org_read"],
  ["Approve or reject leave", "leave.review", "leaves", "review"],
  ["Override leave decisions", "leave.override", "leaves", "override"],
  ["Cancel own leave", "leave.cancel", "leaves", "cancel"],
  ["Manage leave policy (types, opening balances, re-evaluation, LOP feed)", "leave.policy.manage", "leaves", "policy_manage"],
  ["Adjust leave balances", "leave.balance.adjust", "leaves", "balance_adjust"],

  // Payroll
  ["View own payroll", "payroll.own.read", "payroll", "own_read"],
  ["Prepare and run payroll", "payroll.manage", "payroll", "manage"],
  ["Approve payroll runs", "payroll.approve", "payroll", "approve"],
  ["View own payslips", "payslip.own.read", "payroll", "payslip_own_read"],
  // Salary amounts: own permissions, never in general employee lists
  // (payroll.org.read became salary.read on Day 6).
  ["View salaries", "salary.read", "salary", "read"],
  ["Manage salaries", "salary.manage", "salary", "manage"],

  // Notifications
  ["View HR notifications", "notification.read", "notifications", "read"],
  ["View own notifications and their settings", "notification.own.read", "notifications", "own_read"],
  ["Mark notifications read", "notification.update", "notifications", "update"],
  ["Run reminder jobs by hand", "notification.jobs.run", "notifications", "jobs_run"],

  // Announcements
  ["View announcements", "announcement.read", "announcements", "read"],
  ["Manage announcements", "announcement.manage", "announcements", "manage"],

  // Policies
  ["View policies", "policy.read", "policies", "read"],
  ["Manage policies", "policy.manage", "policies", "manage"],

  // Performance
  ["View own performance", "performance.own.read", "performance", "own_read"],
  ["Submit own self-assessment", "performance.self.submit", "performance", "self_submit"],
  ["View team performance", "performance.team.read", "performance", "team_read"],
  ["Submit team performance", "performance.team.submit", "performance", "team_submit"],
  ["Manage HR performance", "performance.hr.manage", "performance", "hr_manage"],
  ["Finalise performance reviews no other HR user can complete", "performance.review.finalise", "performance", "review_finalise"],

  // Organization setup
  ["Manage company profile", "organization.company.manage", "organization", "company_manage"],
  ["Approve company bank and portal changes", "organization.company.approve", "organization", "company_approve"],
  ["Reveal DSC secrets (token password, e-KYC PIN, download key)", "dsc.secret.read", "organization", "dsc_secret_read"],
  ["Accept and return DSCs issued to you (My DSCs)", "dsc.own.manage", "organization", "dsc_own_manage"],
  ["Manage business units", "organization.business_unit.manage", "organization", "business_unit_manage"],
  ["Manage departments", "organization.department.manage", "organization", "department_manage"],
  ["Manage designations", "organization.designation.manage", "organization", "designation_manage"],
  ["Manage job levels", "organization.job_level.manage", "organization", "job_level_manage"],
  ["Manage locations", "organization.location.manage", "organization", "location_manage"],
  ["Manage employee transfers", "organization.transfer.manage", "organization", "transfer_manage"],

  // Celebrations and awards (reading is open to every signed-in person)
  ["Give, change and withdraw awards", "award.manage", "celebrations", "manage"],

  // Access control (role management)
  ["View roles and permissions", "role.read", "access_control", "read"],
  ["Manage custom roles", "role.manage", "access_control", "manage"],
  ["Manage user access", "user.access.manage", "access_control", "user_access_manage"],
]);

export const PERMISSION_CODES = Object.freeze(PERMISSION_DEFINITIONS.map((definition) => definition[1]));

// In the catalogue but given to no default role. Grant per user
// (User.directPermissions) or through a custom role.
// organization.company.approve: maker-checker approver for company bank and
// portal changes; kept separate so the maker cannot also approve by default.
// dsc.secret.read: reveals DSC token passwords, e-KYC PINs and download
// keys; granted per user (src/scripts/grantPermission.js).
// Granted to named people only (scripts/grantPermission.js).
// Payroll and salaries: nobody by default, HR included; granted after
// deploy (docs/DAY6_PLAN.md).
export const NOT_GRANTED_BY_DEFAULT = Object.freeze([
  "organization.company.approve",
  "dsc.secret.read",
  "performance.review.finalise",
  "payroll.manage",
  "payroll.approve",
  "salary.read",
  "salary.manage",
]);

// HR gets everything else. HR users are employees too: they check in and
// out, take lunch, see their own attendance and ask for corrections to it,
// and apply for, view and cancel their own leave. Their correction and
// leave requests are approved by their manager, or by another HR user if
// they have none; never by themselves (regularisationRules, leaveService).
export const NOT_FOR_HR = Object.freeze([]);

// Own attendance and own leave: every default role, HR included
// (test/permissions.test.js).
export const OWN_ATTENDANCE_AND_LEAVE = Object.freeze([
  "attendance.check_in",
  "attendance.check_out",
  "attendance.lunch",
  "attendance.own.read",
  "attendance.regularise",
  "leave.apply",
  "leave.own.read",
  "leave.cancel",
]);

export const DEFAULT_ROLE_PERMISSIONS = Object.freeze({
  hr: Object.freeze(PERMISSION_CODES.filter((code) => !NOT_GRANTED_BY_DEFAULT.includes(code) && !NOT_FOR_HR.includes(code))),

  manager: Object.freeze([
    "dashboard.read",
    "employee.read",
    "employee.profile.read",
    "attendance.check_in",
    "attendance.check_out",
    "attendance.lunch",
    "attendance.own.read",
    "attendance.team.read",
    "attendance.regularise",
    "attendance.regularisation.review",
    "holiday.read",
    "task.read",
    "task_assignment.create",
    "task_assignment.assign",
    "task_assignment.read",
    "task_assignment.team.read",
    "task_assignment.progress",
    "task_assignment.review",
    "help_request.read",
    "help_request.create",
    "help_request.respond",
    "help_request.manage",
    "dar.create",
    "dar.update",
    "dar.own.read",
    "dar.team.read",
    "dar.review",
    "work_breakdown.write",
    "work_breakdown.remark",
    "leave.apply",
    "leave.own.read",
    "leave.cancel",
    "leave.team.read",
    "leave.review",
    "announcement.read",
    "notification.own.read",
    "policy.read",
    "performance.own.read",
    "performance.self.submit",
    "performance.team.read",
    "performance.team.submit",
    "dsc.own.manage",
    // Managers are employees too: their own salary ("My Salary") and
    // payslips (2026-12-09, user's decision; before, only "My Payslips").
    "payroll.own.read",
    "payslip.own.read",
  ]),

  employee: Object.freeze([
    "dashboard.read",
    "employee.profile.read",
    "attendance.check_in",
    "attendance.check_out",
    "attendance.lunch",
    "attendance.own.read",
    "attendance.regularise",
    "holiday.read",
    "task.read",
    "task_assignment.create",
    "task_assignment.read",
    "task_assignment.progress",
    "help_request.read",
    "help_request.create",
    "help_request.respond",
    "dar.create",
    "dar.update",
    "dar.own.read",
    "work_breakdown.write",
    "leave.apply",
    "leave.own.read",
    "leave.cancel",
    "announcement.read",
    "notification.own.read",
    "policy.read",
    "payroll.own.read",
    "payslip.own.read",
    "performance.own.read",
    "performance.self.submit",
    "dsc.own.manage",
  ]),
});

export const DEFAULT_ROLE_NAMES = Object.freeze({ hr: "HR", manager: "Manager", employee: "Employee" });
