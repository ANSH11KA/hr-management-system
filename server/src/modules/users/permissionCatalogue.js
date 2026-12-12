// What the access-control screens show about each permission: a plain
// description, the module it is grouped under, and whether it is
// sensitive. The codes themselves are defined in permissionDefaults.js;
// test/permissionCatalogue.test.js checks every code is described here.

import { PERMISSION_DEFINITIONS } from "./permissionDefaults.js";

export const MODULE_LABELS = Object.freeze({
  dashboard: "Dashboard",
  employees: "Employees",
  attendance: "Attendance",
  holidays: "Holidays",
  shifts: "Shifts",
  tasks: "Tasks",
  team_help: "Team help",
  reports: "Daily activity reports",
  work_breakdown: "Work breakdown",
  leaves: "Leave",
  payroll: "Payroll",
  salary: "Salary",
  notifications: "Notifications",
  announcements: "Announcements",
  policies: "Policies",
  performance: "Performance",
  organization: "Organization",
  celebrations: "Celebrations and awards",
  access_control: "Access control",
});

export const PERMISSION_DESCRIPTIONS = Object.freeze({
  "dashboard.read": "Open the dashboard.",

  "employee.read": "See employee records: everyone with organisation access, otherwise only their team.",
  "employee.create": "Add new employees and send them their sign-in invitation.",
  "employee.update": "Edit employee details other than department, managers, designation, job level, location and company.",
  "employee.deactivate": "Switch off an employee's sign-in.",
  "employee.profile.read": "See and edit their own profile.",
  "employee.documents.read": "Download documents uploaded to employee records.",
  "employee.lifecycle.manage": "Confirm, extend probation, start notice, record exits and rejoin employees.",
  "employee.correct": "Correct a mistake in an employee's department, managers, designation, job level, location or company, with a reason.",
  "employee.clearance.manage": "Run exit clearance checklists and set up the checklist items.",

  "attendance.check_in": "Check in for the day.",
  "attendance.check_out": "Check out for the day.",
  "attendance.lunch": "Start and end their lunch break.",
  "attendance.own.read": "See their own attendance.",
  "attendance.team.read": "See the attendance of the people who report to them.",
  "attendance.org.read": "See everyone's attendance and the attendance reports.",
  "attendance.regularise": "Ask for a correction to their own attendance.",
  "attendance.regularisation.review": "Approve or reject attendance corrections.",
  "attendance.manual_entry": "Enter attendance for an employee (for example when the device missed it).",

  "holiday.read": "See the holiday calendar and choose optional holidays.",
  "holiday.manage": "Add, change and remove holidays.",
  "shift.manage": "Set up shifts and assign them.",

  "task.read": "See task templates.",
  "task.manage": "Create and change task templates.",
  "task_assignment.create": "Create tasks for themselves; with Assign tasks to others, also for others.",
  "task_assignment.assign": "Assign tasks to others and add helpers directly: their team with the team view, anyone with the organisation view.",
  "task_assignment.read": "See the tasks assigned to them or by them.",
  "task_assignment.team.read": "See the tasks of the people who report to them.",
  "task_assignment.org.read": "See every task in the organisation.",
  "task_assignment.progress": "Update progress and status on their tasks.",
  "task_assignment.review": "Review, reopen and comment on tasks they assigned or oversee.",

  "help_request.read": "See help requests they are part of.",
  "help_request.create": "Ask a colleague for help.",
  "help_request.respond": "Accept or decline help requests sent to them, and update progress.",
  "help_request.manage": "Approve or reject help requests that need a manager's review.",
  "help_request.org.read": "See every help request in the organisation.",

  "work_breakdown.write": "Add breakdown entries under their own tasks and daily reports, and change their own entries.",
  "work_breakdown.remark": "Add manager remarks to breakdown entries of the people they oversee.",

  "dar.create": "Write daily activity reports.",
  "dar.update": "Edit and resubmit their own daily reports.",
  "dar.own.read": "See their own daily reports.",
  "dar.team.read": "See the daily reports of the people who report to them.",
  "dar.org.read": "See every daily report and the report summaries.",
  "dar.review": "Approve, reject or send back daily reports.",

  "leave.apply": "Apply for leave.",
  "leave.own.read": "See their own leave and balances.",
  "leave.team.read": "See the leave of the people who report to them.",
  "leave.org.read": "See everyone's leave and the leave reports.",
  "leave.review": "Approve or reject leave at their level of the approval chain.",
  "leave.override": "Change a leave decision after it was made.",
  "leave.cancel": "Cancel their own leave.",
  "leave.policy.manage": "Set up leave types, opening balances, the approval chain and the LOP feed.",
  "leave.balance.adjust": "Adjust an employee's leave balance by hand.",

  "payroll.own.read": "See their own salary.",
  "payroll.manage": "Prepare payroll runs: inputs, TDS, one-off lines, reports and locking.",
  "payroll.approve": "Approve payroll runs prepared by someone else.",
  "payslip.own.read": "Download their own payslips.",
  "salary.read": "See everyone's salary, salary structures and payroll reports.",
  "salary.manage": "Set salaries, structures, components and statutory rules.",

  "notification.read": "See HR notifications.",
  "notification.own.read": "See their own notifications and choose which reach them by email.",
  "notification.update": "Mark notifications as read.",
  "notification.jobs.run": "Run the reminder jobs by hand.",

  "announcement.read": "Read announcements meant for them.",
  "award.manage": "Give an award (Employee of the Week, Month or Year), change it or withdraw it. Everyone can see awards.",
  "announcement.manage": "Publish, change and withdraw announcements, and see who read them.",

  "policy.read": "Read policies meant for them and acknowledge them.",
  "policy.manage": "Publish and change policies, and see who hasn't acknowledged them.",

  "performance.own.read": "See their own performance reviews and goals.",
  "performance.self.submit": "Fill in their own self-assessment.",
  "performance.team.read": "See the performance reviews of the people who report to them.",
  "performance.team.submit": "Evaluate the people who report to them.",
  "performance.hr.manage": "Open review cycles, complete reviews and see performance reports.",
  "performance.review.finalise": "Complete performance reviews when no other HR user can.",

  "organization.company.manage": "Edit company profiles, registrations, bank accounts, portals and DSCs.",
  "organization.company.approve": "Approve company bank and portal changes made by someone else.",
  "dsc.secret.read": "Reveal DSC token passwords, e-KYC PINs and download keys.",
  "dsc.own.manage": "Accept and return the DSCs issued to them.",
  "organization.business_unit.manage": "Set up business units.",
  "organization.department.manage": "Set up departments and sub-departments.",
  "organization.designation.manage": "Set up designations.",
  "organization.job_level.manage": "Set up job levels.",
  "organization.location.manage": "Set up locations.",
  "organization.transfer.manage": "Request and review transfers and promotions.",

  "role.read": "See roles, their permissions and the access audit.",
  "role.manage": "Create, copy, change and deactivate custom roles.",
  "user.access.manage": "Give users roles, and grant or deny single permissions.",
});

// Granting, denying or removing any of these (directly or through a role)
// needs a typed reason and tells every other holder of user.access.manage.
// payroll.own.read and payslip.own.read show only the holder's own pay, so
// they aren't sensitive.
export const SENSITIVE_PERMISSIONS = Object.freeze([
  "payroll.manage",
  "payroll.approve",
  "salary.read",
  "salary.manage",
  "dsc.secret.read",
  "organization.company.approve",
  "performance.review.finalise",
]);

export const isSensitive = (code) => SENSITIVE_PERMISSIONS.includes(code);

// For the screens: modules in catalogue order, each with its permissions.
export const catalogueGroups = () => {
  const groups = new Map();
  for (const [name, code, module] of PERMISSION_DEFINITIONS) {
    if (!groups.has(module)) groups.set(module, { module, label: MODULE_LABELS[module] || module, permissions: [] });
    groups.get(module).permissions.push({ code, name, description: PERMISSION_DESCRIPTIONS[code] || "", sensitive: isSensitive(code) });
  }
  return [...groups.values()];
};
