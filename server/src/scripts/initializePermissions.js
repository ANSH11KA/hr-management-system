
import "../config/dns.js";
import "dotenv/config";
import mongoose from "mongoose";

import { connectDB } from "../config/db.js";
import User from "../modules/users/models/User.js";
import Role from "../modules/users/models/Role.js";
import Permission from "../modules/users/models/Permission.js";

// Default permission catalogue.
// These are action permissions; data scope is enforced separately.
const permissionDefinitions = [
  // Dashboard
  ["Dashboard - View", "dashboard.read", "dashboard", "read"],

  // Employees
  ["View employees", "employee.read", "employees", "read"],
  ["Create employees", "employee.create", "employees", "create"],
  ["Update employees", "employee.update", "employees", "update"],
  ["Deactivate employees", "employee.deactivate", "employees", "deactivate"],
  ["View own profile", "employee.profile.read", "employees", "profile"],

  // Attendance
  ["Check in", "attendance.check_in", "attendance", "check_in"],
  ["Check out", "attendance.check_out", "attendance", "check_out"],
  ["Manage lunch attendance", "attendance.lunch", "attendance", "lunch"],
  ["View own attendance", "attendance.own.read", "attendance", "own_read"],
  ["View team attendance", "attendance.team.read", "attendance", "team_read"],
  ["View organization attendance", "attendance.org.read", "attendance", "org_read"],
  ["Request attendance regularisation", "attendance.regularise", "attendance", "regularise"],
  ["Review attendance regularisation", "attendance.regularisation.review", "attendance", "regularisation_review"],

  // Holidays. Reading the API needs only a login; holiday.read shows the
  // menu item.
  ["View holidays", "holiday.read", "holidays", "read"],
  ["Manage holidays", "holiday.manage", "holidays", "manage"],
  ["Manage shifts", "shift.manage", "shifts", "manage"],

  // Tasks
  ["View tasks", "task.read", "tasks", "read"],
  ["Manage task templates", "task.manage", "tasks", "manage"],
  ["Create task assignments", "task_assignment.create", "tasks", "assignment_create"],
  ["View task assignments", "task_assignment.read", "tasks", "assignment_read"],
  ["Update task progress", "task_assignment.progress", "tasks", "progress"],
  ["Review task progress", "task_assignment.review", "tasks", "review"],

  // Team help
  ["View help requests", "help_request.read", "team_help", "read"],
  ["Create help requests", "help_request.create", "team_help", "create"],
  ["Respond to help requests", "help_request.respond", "team_help", "respond"],
  ["Manage help requests", "help_request.manage", "team_help", "manage"],

  // Daily activity reports
  ["Create daily reports", "dar.create", "reports", "create"],
  ["Update own daily reports", "dar.update", "reports", "update"],
  ["View own daily reports", "dar.own.read", "reports", "own_read"],
  ["View team daily reports", "dar.team.read", "reports", "team_read"],
  ["Review daily reports", "dar.review", "reports", "review"],

  // Leave
  ["Apply for leave", "leave.apply", "leaves", "apply"],
  ["View own leaves", "leave.own.read", "leaves", "own_read"],
  ["View team leaves", "leave.team.read", "leaves", "team_read"],
  ["View organization leaves", "leave.org.read", "leaves", "org_read"],
  ["Approve or reject leave", "leave.review", "leaves", "review"],
  ["Override leave decisions", "leave.override", "leaves", "override"],
  ["Cancel own leave", "leave.cancel", "leaves", "cancel"],

  // Payroll
  ["View own payroll", "payroll.own.read", "payroll", "own_read"],
  ["View organization payroll", "payroll.org.read", "payroll", "org_read"],
  ["Manage payroll", "payroll.manage", "payroll", "manage"],

  // Notifications
  ["View HR notifications", "notification.read", "notifications", "read"],
  ["Mark notifications read", "notification.update", "notifications", "update"],

  // Announcements
  ["View announcements", "announcement.read", "announcements", "read"],
  ["Manage announcements", "announcement.manage", "announcements", "manage"],

  // Policies
  ["View policies", "policy.read", "policies", "read"],
  ["Manage policies", "policy.manage", "policies", "manage"],

  // Performance
  ["View own performance", "performance.own.read", "performance", "own_read"],
  ["View team performance", "performance.team.read", "performance", "team_read"],
  ["Submit team performance", "performance.team.submit", "performance", "team_submit"],
  ["Manage HR performance", "performance.hr.manage", "performance", "hr_manage"],

  // Organization setup
  ["Manage company profile", "organization.company.manage", "organization", "company_manage"],
  ["Approve company bank and portal changes", "organization.company.approve", "organization", "company_approve"],
  ["Manage business units", "organization.business_unit.manage", "organization", "business_unit_manage"],
  ["Manage departments", "organization.department.manage", "organization", "department_manage"],
  ["Manage designations", "organization.designation.manage", "organization", "designation_manage"],
  ["Manage job levels", "organization.job_level.manage", "organization", "job_level_manage"],
  ["Manage locations", "organization.location.manage", "organization", "location_manage"],
  ["Manage employee transfers", "organization.transfer.manage", "organization", "transfer_manage"],

  // Access control (role management)
  ["View roles and permissions", "role.read", "access_control", "read"],
  ["Manage custom roles", "role.manage", "access_control", "manage"],
  ["Manage user access", "user.access.manage", "access_control", "user_access_manage"],
];

// Permissions that exist in the catalogue but are not given to any default
// role. Grant them per user (User.directPermissions) or via a custom role.
// organization.company.approve: maker-checker approver for company bank and
// portal changes; kept separate so the maker cannot also approve by default.
const notGrantedByDefault = new Set(["organization.company.approve"]);

// Role permission policy.
const rolePermissionCodes = {
  hr: permissionDefinitions
    .map((permission) => permission[1])
    .filter((code) => !notGrantedByDefault.has(code)),

  manager: [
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
    "task_assignment.read",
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
    "leave.apply",
    "leave.own.read",
    "leave.team.read",
    "leave.review",
    "announcement.read",
    "policy.read",
    "performance.own.read",
    "performance.team.read",
    "performance.team.submit",
  ],

  employee: [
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
    "leave.apply",
    "leave.own.read",
    "leave.cancel",
    "announcement.read",
    "policy.read",
    "payroll.own.read",
    "performance.own.read",
  ],
};

const initializePermissions = async () => {
  await connectDB();

  console.log("Creating/updating permissions...");

  const permissionIds = new Map();

  for (const [name, code, module, action] of permissionDefinitions) {
    const permission = await Permission.findOneAndUpdate(
      { code },
      {
        $set: { name, module, action, isActive: true },
        $setOnInsert: { description: "" },
      },
      { upsert: true, new: true, runValidators: true }
    );

    permissionIds.set(code, permission._id);
  }

  console.log(`Processed ${permissionIds.size} permissions.`);

  console.log("Creating/updating default roles...");

  const roleIds = new Map();

  for (const [code, permissionCodes] of Object.entries(rolePermissionCodes)) {
    const permissions = permissionCodes
      .map((permissionCode) => permissionIds.get(permissionCode))
      .filter(Boolean);

    const role = await Role.findOneAndUpdate(
      { code },
      {
        $set: {
          name: code === "hr"
            ? "HR"
            : code === "manager"
              ? "Manager"
              : "Employee",
          description: `Default ${code} role`,
          permissions,
          isSystem: true,
          isActive: true,
        },
        $setOnInsert: { createdBy: null, updatedBy: null },
      },
      { upsert: true, new: true, runValidators: true }
    );

    roleIds.set(code, role._id);
    console.log(`Role ${code}: ${permissions.length} permissions.`);
  }

  console.log("Linking existing users to their default roles...");

  let updatedUsers = 0;

  for (const [code, roleId] of roleIds.entries()) {
    const result = await User.updateMany(
      { role: code, roles: { $ne: roleId } },
      { $addToSet: { roles: roleId } }
    );

    updatedUsers += result.modifiedCount || 0;
  }

  console.log(`Updated ${updatedUsers} existing user accounts.`);
  console.log("Permission initialization completed.");
};

try {
  await initializePermissions();
} catch (error) {
  console.error("Permission initialization failed:", error);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
