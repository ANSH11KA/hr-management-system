// The permission-based menu (menu.js) against the menu as it was built from
// three role lists (copied below, as of 2026-12-11): HR, Manager and Employee
// must get exactly the same items, labels, order and grouping.
import { describe, test } from "node:test";
import assert from "node:assert/strict";

import { DEFAULT_ROLE_PERMISSIONS } from "../../../server/src/modules/users/permissionDefaults.js";
import { ACCOUNT_PATHS, menuLinks } from "./menu.js";

// ---- the old menu (Layout.jsx before the change) -------------------------
const adminLinks = [
  ["/", "Dashboard", ["dashboard.read"], "dashboard"],
  ["/employees", "Employees", ["employee.read"], "employees"],
  ["/organization/company", "Company Profile", ["organization.company.manage"], "organisation"],
  ["/organization/business-units", "Business Units", ["organization.business_unit.manage"], "organisation"],
  ["/organization/departments", "Departments", ["organization.department.manage"], "organisation"],
  ["/organization/job-levels", "Job Levels", ["organization.job_level.manage"], "organisation"],
  ["/organization/designations", "Designations", ["organization.designation.manage"], "organisation"],
  ["/organization/locations", "Locations", ["organization.location.manage"], "organisation"],
  ["/organization/transfers", "Employee Transfers", ["organization.transfer.manage"], "employees"],
  ["/tasks", "All Tasks", ["task.read"], "work"],
  ["/attendance", "Attendance", ["attendance.org.read"], "attendance"],
  ["/attendance/report", "Attendance Report", ["attendance.org.read"], "attendance"],
  ["/reports", "Daily Reports", ["dar.review"], "work"],
  ["/leaves", "Leave Requests", ["leave.org.read", "leave.review"], "leave"],
  ["/leave-balances", "Leave Balances", ["leave.org.read"], "leave"],
  ["/leave-report", "Leave Report", ["leave.org.read"], "leave"],
  ["/leave-policy", "Leave Policy", ["leave.policy.manage"], "leave"],
  ["/holidays", "Holidays", ["holiday.manage", "holiday.read"], "attendance"],
  ["/shifts", "Shifts", ["shift.manage"], "attendance"],
  ["/payroll", "Payroll", ["payroll.manage", "payroll.approve", "salary.read", "salary.manage"], "pay"],
  ["/announcements", "Announcements", ["announcement.manage"], "updates"],
  ["/policies", "Company Policies", ["policy.manage"], "updates"],
  // Added with celebrations (2026-12-12): Celebrations for everyone signed
  // in (dashboard.read stands for "signed in": every built-in role has it),
  // Awards for award.manage, HR by default.
  ["/celebrations", "Celebrations", ["dashboard.read"], "updates"],
  ["/awards", "Awards", ["award.manage"], "updates"],
  ["/performance", "Performance Reviews", ["performance.hr.manage", "performance.review.finalise"], "performance"],
  ["/hr-performance", "Monthly Ratings", ["performance.hr.manage"], "performance"],
  ["/access/roles", "Roles", ["role.read"], "access"],
  ["/access/users", "User Access", ["user.access.manage"], "access"],
  ["/access/audit", "Access Audit", ["role.read"], "access"],
];
const managerLinks = [
  ["/", "Dashboard", ["dashboard.read"], "dashboard"],
  ["/tasks", "Team Tasks", ["task_assignment.read"], "work"],
  ["/attendance", "Team Attendance", ["attendance.team.read"], "attendance"],
  ["/attendance/report", "Team Attendance Report", ["attendance.team.read"], "attendance"],
  ["/reports", "Review Daily Reports", ["dar.team.read", "dar.review"], "work"],
  ["/leaves", "Team Leave Requests", ["leave.team.read", "leave.review"], "leave"],
  ["/leave-balances", "Leave Balances", ["leave.team.read", "leave.own.read"], "leave"],
  ["/leave-report", "Team Leave Report", ["leave.team.read"], "leave"],
  ["/holidays", "Holidays", ["holiday.read"], "attendance"],
  ["/my-payroll", "My Salary", ["payroll.own.read"], "pay"],
  ["/my-payslips", "My Payslips", ["payslip.own.read"], "pay"],
  ["/my-announcements", "Announcements", ["announcement.read"], "updates"],
  ["/company-policies", "Company Policies", ["policy.read"], "updates"],
  ["/celebrations", "Celebrations", ["dashboard.read"], "updates"],
  ["/performance", "Performance Reviews", ["performance.team.read", "performance.own.read", "performance.review.finalise"], "performance"],
  ["/manager-performance", "Earlier Daily Ratings", ["performance.team.read"], "performance"],
  ["/my-dscs", "My DSCs", ["dsc.own.manage"], "me"],
  ["/profile", "Profile", ["employee.profile.read"], "me"],
];
const empLinks = [
  ["/", "Dashboard", ["dashboard.read"], "dashboard"],
  ["/tasks", "My Tasks", ["task_assignment.read"], "work"],
  ["/attendance", "My Attendance", ["attendance.own.read"], "attendance"],
  ["/reports", "My Reports", ["dar.own.read"], "work"],
  ["/leaves", "My Leaves", ["leave.own.read"], "leave"],
  ["/leave-balances", "My Leave Balance", ["leave.own.read"], "leave"],
  ["/holidays", "Holidays", ["holiday.read"], "attendance"],
  ["/my-payroll", "My Salary", ["payroll.own.read"], "pay"],
  ["/my-payslips", "My Payslips", ["payslip.own.read"], "pay"],
  ["/profile", "Profile", ["employee.profile.read"], "me"],
  ["/my-announcements", "Announcements", ["announcement.read"], "updates"],
  ["/company-policies", "Company Policies", ["policy.read"], "updates"],
  ["/celebrations", "Celebrations", ["dashboard.read"], "updates"],
  ["/performance", "My Performance", ["performance.own.read", "performance.review.finalise"], "performance"],
  ["/my-performance", "Earlier Ratings", ["performance.own.read"], "performance"],
  ["/my-dscs", "My DSCs", ["dsc.own.manage"], "me"],
];
const LISTS = { hr: adminLinks, manager: managerLinks, employee: empLinks };
const GROUPS = ["dashboard", "employees", "organisation", "attendance", "leave", "work", "performance", "pay", "updates", "access"];

const oldLinks = (roles, permissions) => {
  const seen = new Set();
  return ["hr", "manager", "employee"]
    .filter((role) => roles.includes(role))
    .flatMap((role) => LISTS[role])
    .filter(([path, , required]) => {
      if (seen.has(path) || !required.some((code) => permissions.includes(code))) return false;
      seen.add(path);
      return true;
    })
    .map(([path, label, , group]) => [path, label, group]);
};

// What the person sees in the side menu: each item's tabs in order.
const shown = (links) =>
  Object.fromEntries(GROUPS.map((group) => [group, links.filter((link) => link[2] === group).map(([path, label]) => `${label} ${path}`)]).filter(([, tabs]) => tabs.length));
// The account menu (user block), in order, before Change password.
const account = (links) => ACCOUNT_PATHS.map((path) => links.find((link) => link[0] === path && link[2] === "me")).filter(Boolean).map(([path, label]) => `${label} ${path}`);
// The old account menu: Profile, then My DSCs.
const oldAccount = (links) => ["/profile", "/my-dscs"].map((path) => links.find((link) => link[0] === path && link[2] === "me")).filter(Boolean).map(([path, label]) => `${label} ${path}`);

// task_assignment.assign is new (2026-12-11) and decides no menu entry.
const before = (code) => DEFAULT_ROLE_PERMISSIONS[code].filter((permission) => permission !== "task_assignment.assign");

describe("the built-in roles keep their menu exactly", () => {
  for (const code of ["hr", "manager", "employee"]) {
    test(code, () => {
      const permissions = before(code);
      const old = oldLinks([code], permissions);
      // The side menu, with the new permission or without, with an employee
      // profile or without.
      for (const user of [
        { permissions },
        { permissions: DEFAULT_ROLE_PERMISSIONS[code] },
        { permissions: DEFAULT_ROLE_PERMISSIONS[code], hasEmployeeProfile: true },
        { permissions: DEFAULT_ROLE_PERMISSIONS[code], hasEmployeeProfile: false },
      ]) {
        assert.deepEqual(shown(menuLinks(user)), shown(old));
      }
      // The account menu without a profile: as before.
      assert.deepEqual(account(menuLinks({ permissions: DEFAULT_ROLE_PERMISSIONS[code] })), oldAccount(old));
    });
  }
});

describe("people given roles on User access", () => {
  const union = (...codes) => [...new Set(codes.flatMap(before))];

  test("an employee given the HR role gets HR's menu", () => {
    assert.deepEqual(shown(menuLinks({ permissions: union("employee", "hr") })), shown(oldLinks(["hr"], before("hr"))));
  });

  test("an employee given the Manager role gets the manager's menu", () => {
    assert.deepEqual(shown(menuLinks({ permissions: union("employee", "manager") })), shown(oldLinks(["manager"], before("manager"))));
  });

  test("a read-only organisation-wide custom role gets the organisation views it may read", () => {
    const director = [...before("employee"), "employee.read", "attendance.org.read", "leave.org.read", "task_assignment.org.read", "dar.org.read", "help_request.org.read"];
    const menu = shown(menuLinks({ permissions: director }));
    assert.deepEqual(menu.attendance, ["Attendance /attendance", "Attendance Report /attendance/report", "Holidays /holidays"]);
    assert.deepEqual(menu.leave, ["Leave Requests /leaves", "Leave Balances /leave-balances", "Leave Report /leave-report"]);
    assert.deepEqual(menu.work, ["All Tasks /tasks", "Daily Reports /reports"]);
    assert.equal(menu.employees, undefined, "employee.read alone is the team scope on the server");
    assert.deepEqual(account(menuLinks({ permissions: director })), ["Profile /profile", "My DSCs /my-dscs"], "own pages stay");
  });
});

describe("the account menu: own pages for anyone with an employee profile", () => {
  const all = ["My Salary /my-payroll", "My Payslips /my-payslips", "Profile /profile", "My DSCs /my-dscs"];
  test("HR with a profile reaches their salary and payslips there; the side menu is unchanged", () => {
    const hr = { permissions: DEFAULT_ROLE_PERMISSIONS.hr, hasEmployeeProfile: true };
    assert.deepEqual(account(menuLinks(hr)), all);
    assert.equal(shown(menuLinks(hr)).pay, undefined, "no Pay item in HR's side menu");
  });
  test("a promoted HR gets the same as HR", () => {
    const promoted = { permissions: [...new Set([...before("employee"), ...DEFAULT_ROLE_PERMISSIONS.hr])], hasEmployeeProfile: true };
    assert.deepEqual(account(menuLinks(promoted)), all);
    assert.deepEqual(shown(menuLinks(promoted)), shown(menuLinks({ permissions: DEFAULT_ROLE_PERMISSIONS.hr })));
  });
  test("HR without a profile: nothing, as before", () => {
    assert.deepEqual(account(menuLinks({ permissions: DEFAULT_ROLE_PERMISSIONS.hr, hasEmployeeProfile: false })), []);
  });
  test("managers and employees with a profile: all four (salary and payslips also stay in the side menu)", () => {
    for (const code of ["manager", "employee"]) {
      const user = { permissions: DEFAULT_ROLE_PERMISSIONS[code], hasEmployeeProfile: true };
      assert.deepEqual(account(menuLinks(user)), all, code);
      assert.deepEqual(shown(menuLinks(user)).pay, ["My Salary /my-payroll", "My Payslips /my-payslips"], code);
    }
  });
  test("only the pages whose permission is held", () => {
    const user = { permissions: ["employee.profile.read", "payslip.own.read"], hasEmployeeProfile: true };
    assert.deepEqual(account(menuLinks(user)), ["My Payslips /my-payslips", "Profile /profile"]);
  });
});