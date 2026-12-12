// The side menu, from permissions only. Pure; menu.test.js checks that HR,
// Manager and Employee get exactly the entries, labels and order they had
// when the menu was built from three role lists.
//
// Each entry: [path, group, label]. label is a string, or a function of the
// user returning the label, or "" to leave the entry out. Entries are in
// menu order; the group decides where they show (a tab inside a side-menu
// item, or "me": the user block).
//
// Two rules keep the built-in menus as they were:
//   - an area's label follows its view (organisation, team or own), e.g.
//     Attendance / Team Attendance / My Attendance;
//   - a person who manages access (user.access.manage, HR) gets the
//     administrator menu: their own pages (salary, payslips, profile, DSCs)
//     are left out of it, as HR's menu has always done, and an own page is
//     left out where the person manages the organisation's version
//     (announcements, policies, ratings).

import { can, canAny, scopeOf, SCOPES } from "./access.js";

const byScope = (area, labels) => (user) => labels[scopeOf(user, area)] || "";
const when = (test, label) => (user) => (test(user) ? label : "");
const any = (...codes) => (user) => canAny(user, codes);
const all = (...tests) => (user) => tests.every((test) => test(user));
const not = (test) => (user) => !test(user);
const admin = any("user.access.manage");
// A personal page, unless the person manages access (see above).
const personal = (code, label) => when(all(any(code), not(admin)), label);
const hasProfile = (user) => user?.hasEmployeeProfile === true;
// An account-menu page: with the permission and an employee profile.
// withoutProfile: also without a profile, but then not for an access
// manager (Profile and My DSCs, as the menu always showed them).
const account = (code, label, { withoutProfile = false } = {}) =>
  when(all(any(code), (user) => hasProfile(user) || (withoutProfile && !admin(user))), label);

export const MENU = Object.freeze([
  ["/", "dashboard", when(any("dashboard.read"), "Dashboard")],
  ["/employees", "employees", when(any("employee.create", "employee.update", "employee.deactivate"), "Employees")],
  ["/organization/transfers", "employees", when(any("organization.transfer.manage"), "Employee Transfers")],
  ["/organization/company", "organisation", when(any("organization.company.manage", "organization.company.approve"), "Company Profile")],
  ["/organization/business-units", "organisation", when(any("organization.business_unit.manage"), "Business Units")],
  ["/organization/departments", "organisation", when(any("organization.department.manage"), "Departments")],
  ["/organization/job-levels", "organisation", when(any("organization.job_level.manage"), "Job Levels")],
  ["/organization/designations", "organisation", when(any("organization.designation.manage"), "Designations")],
  ["/organization/locations", "organisation", when(any("organization.location.manage"), "Locations")],
  ["/attendance", "attendance", byScope(SCOPES.attendance, { org: "Attendance", team: "Team Attendance", own: "My Attendance" })],
  ["/attendance/report", "attendance", byScope(SCOPES.attendance, { org: "Attendance Report", team: "Team Attendance Report" })],
  ["/holidays", "attendance", when(any("holiday.read", "holiday.manage"), "Holidays")],
  ["/shifts", "attendance", when(any("shift.manage"), "Shifts")],
  ["/leaves", "leave", byScope(SCOPES.leave, { org: "Leave Requests", team: "Team Leave Requests", own: "My Leaves" })],
  ["/leave-balances", "leave", byScope(SCOPES.leave, { org: "Leave Balances", team: "Leave Balances", own: "My Leave Balance" })],
  ["/leave-report", "leave", byScope(SCOPES.leave, { org: "Leave Report", team: "Team Leave Report" })],
  ["/leave-policy", "leave", when(any("leave.policy.manage"), "Leave Policy")],
  ["/tasks", "work", byScope(SCOPES.tasks, { org: "All Tasks", team: "Team Tasks", own: "My Tasks" })],
  ["/reports", "work", byScope(SCOPES.dar, { org: "Daily Reports", team: "Review Daily Reports", own: "My Reports" })],
  ["/payroll", "pay", when(any("payroll.manage", "payroll.approve", "salary.read", "salary.manage"), "Payroll")],
  ["/my-payroll", "pay", personal("payroll.own.read", "My Salary")],
  ["/my-payslips", "pay", personal("payslip.own.read", "My Payslips")],
  ["/announcements", "updates", when(any("announcement.manage"), "Announcements")],
  ["/policies", "updates", when(any("policy.manage"), "Company Policies")],
  ["/my-announcements", "updates", when(all(any("announcement.read"), not(any("announcement.manage"))), "Announcements")],
  ["/company-policies", "updates", when(all(any("policy.read"), not(any("policy.manage"))), "Company Policies")],
  // Everyone signed in (the page has no permission of its own).
  ["/celebrations", "updates", "Celebrations"],
  ["/awards", "updates", when(any("award.manage"), "Awards")],
  [
    "/performance",
    "performance",
    (user) =>
      canAny(user, ["performance.hr.manage", "performance.team.read", "performance.review.finalise"])
        ? "Performance Reviews"
        : can(user, "performance.own.read")
          ? "My Performance"
          : "",
  ],
  ["/hr-performance", "performance", when(any("performance.hr.manage"), "Monthly Ratings")],
  ["/manager-performance", "performance", when(all(any("performance.team.read"), not(any("performance.hr.manage"))), "Earlier Daily Ratings")],
  [
    "/my-performance",
    "performance",
    when(all(any("performance.own.read"), not(any("performance.team.read", "performance.hr.manage"))), "Earlier Ratings"),
  ],
  ["/access/roles", "access", when(any("role.read"), "Roles")],
  ["/access/users", "access", when(any("user.access.manage"), "User Access")],
  ["/access/audit", "access", when(any("role.read"), "Access Audit")],
  // The account menu (user block), in this order. Someone with an employee
  // profile gets their own pages here whatever else they manage, so an HR
  // who is also an employee reaches their salary and payslips (2026-12-11);
  // the side menu above is unchanged. Without a profile: as before.
  ["/my-payroll", "me", account("payroll.own.read", "My Salary")],
  ["/my-payslips", "me", account("payslip.own.read", "My Payslips")],
  ["/profile", "me", account("employee.profile.read", "Profile", { withoutProfile: true })],
  ["/my-dscs", "me", account("dsc.own.manage", "My DSCs", { withoutProfile: true })],
]);

// The account menu's paths, in order.
export const ACCOUNT_PATHS = Object.freeze(MENU.filter(([, group]) => group === "me").map(([path]) => path));

// The user's menu entries, in order: [path, label, group].
export const menuLinks = (user) =>
  MENU.map(([path, group, label]) => [path, typeof label === "function" ? label(user) : label, group]).filter(([, label]) => label);
