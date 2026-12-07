import { Router } from "express";

import {
  protect,
  authorize,
  requireEmployeeProfile,
} from "../middleware/auth.js";

import * as auth from "../modules/auth/controllers/auth.js";
import * as emp from "../modules/employees/controllers/employee.js";
import * as employeeDraft from "../modules/employees/controllers/employeeDraft.js";
import * as att from "../modules/attendance/controllers/attendance.js";
import * as holiday from "../modules/attendance/controllers/holiday.js";
import * as shift from "../modules/attendance/controllers/shift.js";
import * as regularisation from "../modules/attendance/controllers/regularisation.js";
import * as rep from "../modules/reports/controllers/report.js";
import * as lv from "../modules/leave/controllers/leave.js";
import * as leavePolicy from "../modules/leave/controllers/leavePolicy.js";
import * as task from "../modules/tasks/controllers/task.js";
import * as taskAssignment from "../modules/tasks/controllers/taskAssignment.js";
import * as taskDetail from "../modules/tasks/controllers/taskDetail.js";
import * as darReview from "../modules/daily-reports/controllers/darReview.js";
import * as payroll from "../modules/payroll/controllers/payroll.js";
import * as payrollSettings from "../modules/payroll/controllers/payrollSettings.js";
import * as salaryComponents from "../modules/payroll/controllers/salaryComponents.js";
import * as statutoryRules from "../modules/payroll/controllers/statutoryRules.js";
import * as salaryStructures from "../modules/payroll/controllers/salaryStructures.js";
import * as payrollRuns from "../modules/payroll/controllers/payrollRuns.js";
import * as payrollTds from "../modules/payroll/controllers/payrollTds.js";
import * as payslips from "../modules/payroll/controllers/payslips.js";
import * as payrollReports from "../modules/payroll/controllers/payrollReports.js";
import * as notification from "../modules/notifications/controllers/notification.js";
import * as announcement from "../modules/announcements/controllers/announcement.js";
import * as policy from "../modules/policies/controllers/policy.js";
import * as performance from "../modules/performance/controllers/performance.js";
import * as perfCycle from "../modules/performance/controllers/performanceCycle.js";
import * as teamHelpRequest from "../modules/tasks/controllers/teamHelpRequest.js";
import * as organization from "../modules/organization/controllers/organization.js";
import * as companyProfile from "../modules/organization/controllers/companyProfile.js";
import { createUpload } from "../middleware/uploadFactory.js";
import * as businessUnit from "../modules/organization/controllers/businessUnit.js";
import * as department from "../modules/organization/controllers/department.js";
import * as designation from "../modules/organization/controllers/designation.js";
import * as jobLevel from "../modules/organization/controllers/jobLevel.js";
import * as location from "../modules/organization/controllers/location.js";
import * as employeeTransfer from "../modules/organization/controllers/employeeTransfer.js";
import { requireAnyPermission, requirePermission } from "../middleware/permission.js";

import { POLICY_UPLOAD_DIR } from "../modules/policies/services/policyService.js";
import { dashboard, workDashboard } from "../modules/dashboard/controllers/dashboard.js";
import * as roleControllers from "../modules/users/controllers/roles.js";
import * as userAccessControllers from "../modules/users/controllers/userAccess.js";
import { accessAudit } from "../modules/users/controllers/accessAudit.js";
import { employeeUpload } from "../middleware/employeeUpload.js";

const r = Router();

// =====================================
// ROLE PERMISSIONS
// =====================================

const admin = authorize("hr");
const hrOnly = authorize("hr");
const managerOnly = authorize("manager");
const managerOrEmployee = authorize("manager", "employee");
const adminOrManager = authorize("hr", "manager");
// Company Profile: HR role AND the RBAC permission (spec §7).
const manageCompany = requirePermission("organization.company.manage");
const approveCompany = requirePermission("organization.company.approve");
const companyDocumentUpload = createUpload({ subdir: companyProfile.COMPANY_DOCUMENT_DIR }).single("file");
// Require employee profile for managers.
// Admin accounts do not require an employee profile.
// Leave readers and reviewers without organisation scope (leave.org.read)
// act on their team, which needs their employee profile. From
// permissions, not role names; the route's permission middleware runs
// first and sets req.permissions.
const requireManagerProfile = (req, res, next) => {
  if (!(req.permissions || []).includes("leave.org.read") && !req.employee) {
    return res.status(403).json({
      message: "Manager employee profile not found. Please contact HR.",
    });
  }

  next();
};

// =====================================
// AUTHENTICATION
// =====================================

r.post("/auth/login", auth.login);
r.post("/auth/manager-login", auth.managerLogin);
r.get("/auth/me", protect, auth.me);

// Set a password from an invite link (public, rate limited in app.js)
r.get("/auth/invite/:token", auth.inviteInfo);
r.post("/auth/invite/:token", auth.acceptInvite);

// =====================================
// EMPLOYEE MANAGEMENT
// =====================================

// Create employee drafts (autosaved form; employee.create)
const createsEmployees = requirePermission("employee.create");
r.get("/employee-drafts", protect, createsEmployees, employeeDraft.list);
r.post("/employee-drafts", protect, createsEmployees, employeeDraft.create);
r.get("/employee-drafts/:id", protect, createsEmployees, employeeDraft.get);
r.put("/employee-drafts/:id", protect, createsEmployees, employeeDraft.save);
r.delete("/employee-drafts/:id", protect, createsEmployees, employeeDraft.remove);

// New set-password link for an employee who hasn't used theirs
r.post("/employees/:id/invite", protect, createsEmployees, emp.regenerateInvite);

// Permissions, not roles (defaults in modules/users/permissionDefaults.js
// keep what each role could do before). Data scope stays in the
// controllers: only HR sees every employee; others see themselves and,
// as managers, their reports.

// Create employee (HR)
r.post(
  "/employees",
  protect,
  requirePermission("employee.create"),
  employeeUpload,
  emp.createEmployee
);

// Update employee (HR)
r.put(
  "/employees/:id",
  protect,
  requirePermission("employee.update"),
  employeeUpload,
  emp.updateEmployee
);

// List employees (HR: all; managers: their reports)
r.get(
  "/employees",
  protect,
  requirePermission("employee.read"),
  requireManagerProfile,
  emp.listEmployees
);

// Employee profile picture (self, reports, HR)
r.get(
  "/employees/:id/profile-picture",
  protect,
  requirePermission("employee.profile.read"),
  emp.getEmployeeProfilePicture
);

// Download employee documents (HR)
r.get(
  "/employees/:id/documents/:documentId",
  protect,
  requirePermission("employee.documents.read"),
  emp.downloadEmployeeDocument
);

// Who may be chosen as a reporting manager (employee forms, transfers)
r.get(
  "/employees/manager-options",
  protect,
  requireAnyPermission("employee.create", "employee.update", "organization.transfer.manage"),
  emp.managerOptions
);

// Get individual employee (self, reports, HR)
r.get(
  "/employees/:id",
  protect,
  requirePermission("employee.profile.read"),
  emp.getEmployee
);

// Deactivate employee (HR)
r.patch(
  "/employees/:id/deactivate",
  protect,
  requirePermission("employee.deactivate"),
  emp.deactivateEmployee
);

// Employment lifecycle: confirm, extend probation, notice, exit (HR)
const manageLifecycle = requirePermission("employee.lifecycle.manage");
r.get("/employees/:id/lifecycle", protect, manageLifecycle, emp.lifecycle);
r.post("/employees/:id/lifecycle", protect, manageLifecycle, emp.lifecycleAction);

// History (transfers, promotions, corrections, lifecycle): HR anyone's,
// an employee their own, a manager their reports' (checked in the
// service). And HR's "Correct a mistake" in the organization assignment.
r.get(
  "/employees/:id/history",
  protect,
  requireAnyPermission("employee.update", "employee.read", "employee.profile.read"),
  emp.history
);
r.post("/employees/:id/corrections", protect, requirePermission("employee.correct"), emp.correct);

// Exit clearance (HR with employee.clearance.manage; a reporting manager
// sees their report's and clears the handover item: checked in the service)
const seesClearance = requireAnyPermission("employee.clearance.manage", "employee.read");
r.get("/employees/:id/clearance", protect, seesClearance, emp.clearance);
r.post("/employees/:id/clearance", protect, requirePermission("employee.clearance.manage"), emp.startClearance);
r.patch("/employees/:id/clearance/items/:key", protect, seesClearance, emp.setClearanceItemStatus);

// =====================================
// ATTENDANCE MANAGEMENT
// =====================================

// Check in
r.post(
  "/attendance/check-in",
  protect,
  requirePermission("attendance.check_in"),
  requireEmployeeProfile,
  att.checkIn
);

// Check out
r.post(
  "/attendance/check-out",
  protect,
  requirePermission("attendance.check_out"),
  requireEmployeeProfile,
  att.checkOut
);

// Own attendance history
r.get(
  "/attendance/me",
  protect,
  requirePermission("attendance.own.read"),
  requireEmployeeProfile,
  att.myHistory
);

// Organization attendance (attendance.org.read) or team attendance
// (attendance.team.read: direct and indirect reports)
r.get(
  "/attendance",
  protect,
  requireAnyPermission("attendance.org.read", "attendance.team.read"),
  requireManagerProfile,
  att.listAll
);

// Monthly report (muster roll and totals), same scope as above
r.get(
  "/attendance/reports/monthly",
  protect,
  requireAnyPermission("attendance.org.read", "attendance.team.read"),
  requireManagerProfile,
  att.monthlyReport
);

// Start lunch break
r.post(
  "/attendance/lunch-out",
  protect,
  requirePermission("attendance.lunch"),
  requireEmployeeProfile,
  att.lunchOut
);

// End lunch break
r.post(
  "/attendance/lunch-in",
  protect,
  requirePermission("attendance.lunch"),
  requireEmployeeProfile,
  att.lunchIn
);

// Regularisation: correct a past day (own requests; reviewers approve)
const regulariseOwn = requirePermission("attendance.regularise");
const reviewRegularisations = requirePermission("attendance.regularisation.review");
r.post("/attendance/regularisations", protect, regulariseOwn, requireEmployeeProfile, regularisation.create);
r.get("/attendance/regularisations/me", protect, regulariseOwn, requireEmployeeProfile, regularisation.mine);
r.patch("/attendance/regularisations/:id/cancel", protect, regulariseOwn, requireEmployeeProfile, regularisation.cancel);
r.get("/attendance/regularisations", protect, reviewRegularisations, regularisation.list);
r.patch("/attendance/regularisations/:id/review", protect, reviewRegularisations, regularisation.review);

// HR enters a day for an employee (recorded as an approved regularisation)
r.post("/attendance/manual-entries", protect, requirePermission("attendance.manual_entry"), regularisation.manualEntry);

// =====================================
// HOLIDAYS
// =====================================

// holiday.read (every default role): managers of holidays see all; others
// see those that apply to them.
r.get("/holidays", protect, requirePermission("holiday.read"), holiday.list);

// Choose / withdraw one's own optional holiday (Holiday.type "Optional")
r.post("/holidays/:id/choose", protect, requirePermission("holiday.read"), requireEmployeeProfile, holiday.choose);
r.delete("/holidays/:id/choose", protect, requirePermission("holiday.read"), requireEmployeeProfile, holiday.withdraw);

// HR (holiday.manage)
const manageHolidays = requirePermission("holiday.manage");
// Transfers and promotions: organization.transfer.manage (HR by default).
const manageTransfers = requirePermission("organization.transfer.manage");
const manageAnnouncements = requirePermission("announcement.manage");
const managePolicies = requirePermission("policy.manage");
r.post("/holidays", protect, manageHolidays, holiday.create);
r.put("/holidays/:id", protect, manageHolidays, holiday.update);
r.delete("/holidays/:id", protect, manageHolidays, holiday.remove);

// =====================================
// SHIFTS (shift.manage)
// =====================================

const manageShifts = requirePermission("shift.manage");
r.get("/shifts", protect, manageShifts, shift.list);
r.post("/shifts", protect, manageShifts, shift.create);
r.put("/shifts/:id", protect, manageShifts, shift.update);
r.delete("/shifts/:id", protect, manageShifts, shift.remove);
r.get("/shifts/:id/assignments", protect, manageShifts, shift.assignments);
r.put("/shifts/:id/assignments", protect, manageShifts, shift.assign);
r.get("/shifts/:id/candidates", protect, manageShifts, shift.candidates);

// =====================================
// TASK TEMPLATES
// =====================================

// Templates: task.manage creates and edits them and sees them all; task.read
// sees those for the user's department and designation.
const manageTaskTemplates = requirePermission("task.manage");
r.post("/tasks", protect, manageTaskTemplates, task.createTask);
r.get("/tasks", protect, requireAnyPermission("task.read", "task.manage"), task.listTasks);
r.put("/tasks/:id", protect, manageTaskTemplates, task.updateTask);
r.patch("/tasks/:id/deactivate", protect, manageTaskTemplates, task.deactivateTask);

// =====================================
// EMPLOYEE TASK ASSIGNMENTS
// =====================================
// Scope (taskAssignmentRules): task_assignment.org.read everyone,
// task_assignment.team.read own and the reporting tree, otherwise own
// (and tasks the user helps on). Create: self-assign, or assign to
// someone in scope.
const readTasks = requireAnyPermission("task_assignment.read", "task_assignment.team.read", "task_assignment.org.read");
const reviewTasks = requireAnyPermission("task_assignment.review");
const progressTasks = requirePermission("task_assignment.progress");

r.post("/task-assignments", protect, requireAnyPermission("task_assignment.create"), taskAssignment.createAssignment);
r.get("/task-assignments", protect, readTasks, taskAssignment.listAssignments);

// Edit (title, description, priority, dates) and reopen a completed task:
// the assigner only; a completed task can't be edited
r.patch("/task-assignments/:id", protect, requireAnyPermission("task_assignment.create"), taskAssignment.editAssignment);
r.patch("/task-assignments/:id/reopen", protect, requireAnyPermission("task_assignment.create"), taskAssignment.reopenAssignment);
// Helpers added or removed directly by the assigner (people in their scope)
r.post("/task-assignments/:id/helpers", protect, requireAnyPermission("task_assignment.create"), taskAssignment.addHelper);
r.delete("/task-assignments/:id/helpers/:employeeId", protect, requireAnyPermission("task_assignment.create"), taskAssignment.removeHelper);

// One task with its history, comments and files (anyone who can see it);
// comments by anyone who can see it; files by the assignee, a helper or
// the assigner (not once completed), removed by whoever added them
const taskAttachmentUpload = createUpload({ subdir: taskDetail.TASK_ATTACHMENT_DIR }).single("file");
r.get("/task-assignments/:id", protect, readTasks, taskDetail.getAssignment);
r.post("/task-assignments/:id/comments", protect, readTasks, taskDetail.addComment);
r.post("/task-assignments/:id/attachments", protect, readTasks, taskAttachmentUpload, taskDetail.uploadAttachment);
r.get("/task-assignments/:id/attachments/:attachmentId", protect, readTasks, taskDetail.downloadAttachment);
r.delete("/task-assignments/:id/attachments/:attachmentId", protect, readTasks, taskDetail.removeAttachment);

// Progress and breakdown: the assignee or a helper
r.patch("/task-assignments/:id/progress", protect, progressTasks, requireEmployeeProfile, taskAssignment.updateProgress);
r.put("/task-assignments/:id/breakdown", protect, progressTasks, requireEmployeeProfile, taskAssignment.saveBreakdown);

// Review remark on a breakdown step, and deactivation (in scope; never on
// one's own task, except deactivating one the user created)
r.patch("/task-assignments/:id/breakdown/:stepId/manager-remark", protect, reviewTasks, taskAssignment.saveManagerRemark);
r.patch("/task-assignments/:id/deactivate", protect, reviewTasks, taskAssignment.deactivateAssignment);

// =====================================
// TEAM HELP REQUEST ROUTES
// =====================================

// Scope: help_request.org.read everything; otherwise requests the user
// made, helps on or reviews (helpRequestRules). The requester creates and
// cancels (help_request.create); the helper answers and reports progress
// (help_request.respond); the helper's manager, or HR when nobody can,
// approves, rejects and revokes (help_request.manage). Nobody acts on
// their own request.
const readHelp = requireAnyPermission("help_request.read", "help_request.org.read");
const askHelp = requireAnyPermission("help_request.create");
const giveHelp = requireAnyPermission("help_request.respond");
const reviewHelp = requireAnyPermission("help_request.manage");

r.get("/help-requests", protect, readHelp, teamHelpRequest.listHelpRequests);
r.get("/help-requests/team-members", protect, askHelp, requireEmployeeProfile, teamHelpRequest.listTeamMembers);
r.get("/help-requests/contributions", protect, readHelp, teamHelpRequest.helperContributions);
r.post("/help-requests", protect, askHelp, requireEmployeeProfile, teamHelpRequest.createHelpRequest);
r.patch("/help-requests/:id/helper-response", protect, giveHelp, requireEmployeeProfile, teamHelpRequest.respondToHelpRequest);
r.patch("/help-requests/:id/progress", protect, giveHelp, requireEmployeeProfile, teamHelpRequest.updateHelpProgress);
r.patch("/help-requests/:id/manager-response", protect, reviewHelp, teamHelpRequest.respondToManagerHelpRequest);
r.patch("/help-requests/:id/revoke", protect, reviewHelp, teamHelpRequest.revokeHelpRequest);
r.patch("/help-requests/:id/cancel", protect, askHelp, requireEmployeeProfile, teamHelpRequest.cancelHelpRequest);

// =====================================
// DAILY ACTIVITY REPORTS (DAR)
// =====================================

// Scope: own (dar.own.read), team (dar.team.read), organisation
// (dar.org.read). Drafts are seen only by their owner. A draft or a report
// sent back for revision can be edited and (re)submitted on a later day.
// Reviews: in scope, never one's own (darRules, controller).
const readDar = requireAnyPermission("dar.own.read", "dar.team.read", "dar.org.read");
r.post("/reports", protect, requirePermission("dar.create"), requireEmployeeProfile, rep.createReport);
r.put("/reports/:id", protect, requirePermission("dar.update"), requireEmployeeProfile, rep.updateReport);
r.get("/reports/me", protect, requirePermission("dar.own.read"), requireEmployeeProfile, rep.myReports);
r.get("/reports/me/status", protect, requirePermission("dar.own.read"), requireEmployeeProfile, rep.myDarStatus);
r.get("/reports", protect, readDar, rep.listReports);
// Weekly / monthly report: ?week=YYYY-MM-DD | month=YYYY-MM | from=&to=, &format=csv
r.get("/reports/summary", protect, readDar, rep.darSummary);
r.get("/reports/:id", protect, readDar, rep.getReport);

// One decision on the whole report, optional remarks per line (in team or
// organisation scope, never one's own).
r.post("/reports/:id/review", protect, requirePermission("dar.review"), requireAnyPermission("dar.team.read", "dar.org.read"), darReview.reviewReport);

// Files: the owner adds them until the report is decided and removes their
// own while it is editable; anyone who can see the report downloads them.
const darAttachmentUpload = createUpload({ subdir: darReview.DAR_ATTACHMENT_DIR }).single("file");
// Policy documents: PDF only, field "document" (as before).
const policyUpload = createUpload({ subdir: POLICY_UPLOAD_DIR, allowedTypes: ["application/pdf"], typeError: "Only PDF documents are allowed." }).single("document");
r.post("/reports/:id/attachments", protect, requirePermission("dar.update"), requireEmployeeProfile, darAttachmentUpload, darReview.uploadReportAttachment);
r.get("/reports/:id/attachments/:attachmentId", protect, readDar, darReview.downloadReportAttachment);
r.delete("/reports/:id/attachments/:attachmentId", protect, requirePermission("dar.update"), darReview.removeReportAttachment);


// =====================================
// LEAVE MANAGEMENT (permissions; default roles keep the access the role
// checks gave: managers and employees apply, managers and HR review)
// =====================================

const applyLeave = requirePermission("leave.apply");
// Scope: leave.org.read = everyone, otherwise direct and indirect reports
// (requireAnyPermission sets req.permissions for the handlers).
const readLeaves = requireAnyPermission("leave.org.read", "leave.team.read");
const reviewLeave = requireAnyPermission("leave.review");
const manageLeavePolicy = requirePermission("leave.policy.manage");

// Apply for leave. A manager's leave is reviewed by their own manager, or
// HR if they have none (leaveService.assertCanReviewLeave).
r.post("/leaves", protect, applyLeave, requireEmployeeProfile, lv.applyLeave);

// What a request would cost (paid days and LOP) before applying
r.get("/leaves/preview", protect, applyLeave, requireEmployeeProfile, lv.previewLeave);

// Own leave history
r.get("/leaves/me", protect, requirePermission("leave.own.read"), requireEmployeeProfile, lv.myLeaves);

// Cancel own leave: pending, or approved before it starts
r.patch("/leaves/:id/cancel", protect, requirePermission("leave.cancel"), requireEmployeeProfile, lv.cancelLeave);

// List leave requests (scope as above)
r.get("/leaves", protect, readLeaves, requireManagerProfile, lv.listLeaves);

// Approve / reject (leave.review; anyone's with leave.org.read, otherwise
// reports only)
r.patch("/leaves/:id/approve", protect, reviewLeave, requireManagerProfile, (req, res, next) => {
  req.body.status = "Approved";
  return lv.decide(req, res, next);
});
r.patch("/leaves/:id/reject", protect, reviewLeave, requireManagerProfile, (req, res, next) => {
  req.body.status = "Rejected";
  return lv.decide(req, res, next);
});

// Override an already approved or rejected leave decision
r.patch("/leaves/:id/override", protect, requirePermission("leave.override"), lv.overrideLeave);

// =====================================
// LEAVE TYPES, BALANCES AND POLICY (docs/LEAVE_POLICY.md)
// =====================================

// Leave types: everyone signed in reads; leave.policy.manage configures
r.get("/leave-types", protect, leavePolicy.types);
r.put("/leave-types/:code", protect, manageLeavePolicy, leavePolicy.updateType);

// Own balances and ledger
r.get("/leave-balances/me", protect, requirePermission("leave.own.read"), requireEmployeeProfile, leavePolicy.myBalances);

// Balances (scope as for leave requests)
r.get("/leave-balances", protect, readLeaves, requireManagerProfile, leavePolicy.balances);
r.get("/leave-balances/:employeeId/ledger", protect, readLeaves, requireManagerProfile, leavePolicy.ledger);

// Adjust a balance with a reason (audited)
r.post("/leave-balances/:employeeId/adjust", protect, requirePermission("leave.balance.adjust"), leavePolicy.adjust);

// Policy start date and backfill, re-evaluation, LOP feed, audit
r.get("/leave-policy/settings", protect, manageLeavePolicy, leavePolicy.settings);
// Approval chain: levels a new leave request passes through (empty = the
// manager, or HR when there is none)
r.get("/leave-policy/approval-chain", protect, manageLeavePolicy, leavePolicy.approvalChain);
r.put("/leave-policy/approval-chain", protect, manageLeavePolicy, leavePolicy.saveChain);
r.post("/leave-policy/backfill/preview", protect, manageLeavePolicy, leavePolicy.backfillPreview);
r.post("/leave-policy/backfill/apply", protect, manageLeavePolicy, leavePolicy.backfillApply);
r.get("/leave-policy/reevaluation", protect, manageLeavePolicy, leavePolicy.reevaluationPreview);
r.post("/leave-policy/reevaluation/apply", protect, manageLeavePolicy, leavePolicy.reevaluationApply);
r.get("/leave-policy/lop", protect, manageLeavePolicy, leavePolicy.lop);
r.get("/leave-policy/audit", protect, manageLeavePolicy, leavePolicy.audit);

// Leave taken in a range, by employee, type and department (same scope as
// balances); ?format=csv downloads it
r.get("/leave-reports/summary", protect, readLeaves, requireManagerProfile, leavePolicy.report);

// =====================================
// PAYROLL MANAGEMENT
// Salary amounts need salary.read / salary.manage; payroll runs
// payroll.manage / payroll.approve. Nobody holds them by default (granted
// with grantPermission.js). Everyone: their own salary and payslips.
// =====================================

// Salary structures (older records): salary.read to view, salary.manage to change
r.get("/payroll", protect, requirePermission("salary.read"), payroll.listSalaryStructures);
r.get("/payroll/employees/:employeeId", protect, requirePermission("salary.read"), payroll.getEmployeeSalaryHistory);
r.post("/payroll/salary-structures", protect, requirePermission("salary.manage"), payroll.createSalaryStructure);
r.put("/payroll/salary-structures/:id", protect, requirePermission("salary.manage"), payroll.updateSalaryStructure);

// Company payroll settings: proration basis, rounding, pay day
r.get("/payroll/settings/:companyId", protect, requirePermission("payroll.manage"), payrollSettings.getSettings);
r.put("/payroll/settings/:companyId", protect, requirePermission("payroll.manage"), payrollSettings.updateSettings);

// Salary components per company (seeded on first view)
const viewPayrollSetup = requireAnyPermission("salary.read", "salary.manage", "payroll.manage", "payroll.approve");
r.get("/payroll/companies", protect, viewPayrollSetup, payrollSettings.companies);
r.get("/payroll/components/:companyId", protect, viewPayrollSetup, salaryComponents.list);
r.post("/payroll/components/:companyId", protect, requirePermission("salary.manage"), salaryComponents.create);
r.get("/payroll/component/:id", protect, viewPayrollSetup, salaryComponents.get);
r.put("/payroll/component/:id", protect, requirePermission("salary.manage"), salaryComponents.update);

// Statutory rule sets (PF, ESI, PT and LWF per state, TDS estimate)
r.get("/payroll/statutory", protect, viewPayrollSetup, statutoryRules.list);
r.get("/payroll/statutory/:id", protect, viewPayrollSetup, statutoryRules.get);
r.post("/payroll/statutory", protect, requirePermission("payroll.manage"), statutoryRules.create);
r.put("/payroll/statutory/:id", protect, requirePermission("payroll.manage"), statutoryRules.update);
r.post("/payroll/statutory/:id/verify", protect, requireAnyPermission("payroll.manage", "payroll.approve"), statutoryRules.verify);

// Salary structure templates
r.get("/payroll/templates/:companyId", protect, viewPayrollSetup, salaryStructures.listTemplates);
r.post("/payroll/templates/:companyId", protect, requirePermission("salary.manage"), salaryStructures.createTemplate);
r.get("/payroll/template/:id", protect, viewPayrollSetup, salaryStructures.getTemplate);
r.put("/payroll/template/:id", protect, requirePermission("salary.manage"), salaryStructures.updateTemplate);
r.post("/payroll/template/:id/state", protect, requirePermission("salary.manage"), salaryStructures.templateAction);

// Employee salaries (assignments): never in general employee lists
r.get("/payroll/assignments", protect, requirePermission("salary.read"), salaryStructures.roster);
r.get("/payroll/assignments/employee/:employeeId", protect, requirePermission("salary.read"), salaryStructures.history);
r.post("/payroll/assignments/preview", protect, requireAnyPermission("salary.manage", "salary.read"), salaryStructures.preview);
r.post("/payroll/assignments", protect, requirePermission("salary.manage"), salaryStructures.assign);
r.get("/payroll/proposals", protect, requirePermission("salary.read"), salaryStructures.proposals);
r.post("/payroll/proposals/:id/confirm", protect, requirePermission("salary.manage"), salaryStructures.confirmProposal);
r.post("/payroll/proposals/:id/reject", protect, requirePermission("salary.manage"), salaryStructures.rejectProposal);

// Payroll runs (one per company and month)
const viewRuns = requireAnyPermission("payroll.manage", "payroll.approve");
r.get("/payroll/runs", protect, viewRuns, payrollRuns.list);
r.post("/payroll/runs", protect, requirePermission("payroll.manage"), payrollRuns.create);
r.get("/payroll/runs/:id", protect, viewRuns, payrollRuns.get);
r.get("/payroll/runs/:id/entries/:entryId", protect, viewRuns, payrollRuns.entry);
r.post("/payroll/runs/:id/calculate", protect, requirePermission("payroll.manage"), payrollRuns.calculate);
r.post("/payroll/runs/:id/entries/:entryId/one-offs", protect, requirePermission("payroll.manage"), payrollRuns.addOneOff);
r.delete("/payroll/runs/:id/entries/:entryId/one-offs/:lineId", protect, requirePermission("payroll.manage"), payrollRuns.removeOneOff);
r.post("/payroll/runs/:id/submit", protect, requirePermission("payroll.manage"), payrollRuns.submit);
r.post("/payroll/runs/:id/return", protect, viewRuns, payrollRuns.returnRun);
r.post("/payroll/runs/:id/approve", protect, requirePermission("payroll.approve"), payrollRuns.approve);
r.post("/payroll/runs/:id/lock", protect, viewRuns, payrollRuns.lock);
r.get("/payroll/carry-overs", protect, viewRuns, payrollRuns.carryOvers);

// TDS per employee and month: entered, imported (CSV) or copied from the
// labelled estimate
r.get("/payroll/tds", protect, requirePermission("payroll.manage"), payrollTds.list);
r.post("/payroll/tds/import", protect, requirePermission("payroll.manage"), payrollTds.importCsv);
r.put("/payroll/tds/:employeeId", protect, requirePermission("payroll.manage"), payrollTds.set);
r.post("/payroll/tds/:employeeId/use-estimate", protect, requirePermission("payroll.manage"), payrollTds.useEstimate);

// Payroll reports per run (?format=csv): register and statutory summary for
// payroll and salary viewers; the bank transfer list (full account numbers)
// for payroll.manage / payroll.approve only, once approved
const viewPayrollReports = requireAnyPermission("salary.read", "payroll.manage", "payroll.approve");
r.get("/payroll/runs/:runId/reports/register", protect, viewPayrollReports, payrollReports.register);
r.get("/payroll/runs/:runId/reports/statutory", protect, viewPayrollReports, payrollReports.statutory);
r.get("/payroll/runs/:runId/reports/bank-transfer", protect, requireAnyPermission("payroll.manage", "payroll.approve"), payrollReports.bankTransfer);

// Payslips: own (locked runs only); any employee's for payroll viewers
const viewAnyPayslip = requireAnyPermission("salary.read", "payroll.manage", "payroll.approve");
r.get("/payslips/me", protect, requirePermission("payslip.own.read"), requireEmployeeProfile, payslips.mine);
r.get("/payslips/me/:entryId/pdf", protect, requirePermission("payslip.own.read"), requireEmployeeProfile, payslips.myPdf);
r.get("/payroll/employees/:employeeId/payslips", protect, viewAnyPayslip, payslips.forEmployee);
r.get("/payroll/payslips/:entryId/pdf", protect, viewAnyPayslip, payslips.anyPdf);

// Own salary and salary history
r.get("/payroll/me", protect, requirePermission("payroll.own.read"), requireEmployeeProfile, payroll.getMySalary);

// =====================================
// NOTIFICATIONS
// =====================================

// Own notifications and unread count (HR also sees the shared HR inbox;
// notifications/controllers/notification.js inboxFilter)
r.get(
  "/notifications",
  protect,
  requirePermission("notification.own.read"),
  notification.getNotifications
);

// My notification settings (email per category)
r.get("/notifications/preferences", protect, requirePermission("notification.own.read"), notification.myPreferences);
r.put("/notifications/preferences", protect, requirePermission("notification.own.read"), notification.updateMyPreferences);

// Reminder jobs (DAR, task deadlines, policies to acknowledge, announcements
// that went live): not scheduled; run by hand with notification.jobs.run
r.get("/notifications/jobs", protect, requirePermission("notification.jobs.run"), notification.reminderJobs);
r.post("/notifications/jobs/:job/run", protect, requirePermission("notification.jobs.run"), notification.runReminderJob);

// Mark one of them as read
r.patch(
  "/notifications/:id/read",
  protect,
  requirePermission("notification.own.read"),
  notification.markNotificationRead
);

// =====================================
// HR ANNOUNCEMENTS
// announcement.manage to manage (HR by default), announcement.read to read
// =====================================

// HR: Create announcement
r.post(
  "/announcements",
  protect,
  manageAnnouncements,
  announcement.createAnnouncement
);

// HR: View all announcements (including drafts)
r.get(
  "/announcements",
  protect,
  manageAnnouncements,
  announcement.listAnnouncements
);

// Employee / Manager: View published announcements only
// HR / Manager / Employee: View published announcements
r.get(
  "/announcements/employee",
  protect,
  requirePermission("announcement.read"),
  announcement.listPublishedAnnouncements
);

// Read (the viewer, live and meant for them) / who has read it (HR, CSV)
r.post("/announcements/:id/read", protect, requirePermission("announcement.read"), announcement.markAnnouncementRead);
r.get("/announcements/:id/reads", protect, manageAnnouncements, announcement.announcementReads);

// One announcement: HR any (with history), others a live one meant for them
r.get("/announcements/:id", protect, requireAnyPermission("announcement.manage", "announcement.read"), announcement.getAnnouncement);

// HR: edit, publish, archive (/deactivate kept for older clients)
r.put("/announcements/:id", protect, manageAnnouncements, announcement.updateAnnouncement);
r.post("/announcements/:id/publish", protect, manageAnnouncements, announcement.publishAnnouncement);
r.patch("/announcements/:id/archive", protect, manageAnnouncements, announcement.archiveAnnouncement);
r.patch("/announcements/:id/deactivate", protect, manageAnnouncements, announcement.archiveAnnouncement);

// =====================================
// COMPANY POLICIES
// policy.manage to manage (HR by default), policy.read to read
// =====================================

// HR: Create policy with optional PDF
r.post(
  "/policies",
  protect,
  managePolicies,
  policyUpload,
  policy.createPolicy
);

// HR: View all policies
r.get(
  "/policies",
  protect,
  managePolicies,
  policy.listPolicies
);

// Employee / Manager: View published policies
r.get(
  "/policies/employee",
  protect,
  requirePermission("policy.read"),
  policy.listPublishedPolicies
);

// HR / Employee / Manager: View or download policy PDF
r.get(
  "/policies/:id/document",
  protect,
  requirePermission("policy.read"),
  policy.getPolicyDocument
);

// HR: View individual policy
r.get(
  "/policies/:id",
  protect,
  managePolicies,
  policy.getPolicy
);

// HR: Edit policy and optionally replace PDF
r.put(
  "/policies/:id",
  protect,
  managePolicies,
  policyUpload,
  policy.updatePolicy
);

// HR: Deactivate policy
r.patch(
  "/policies/:id/deactivate",
  protect,
  managePolicies,
  policy.archivePolicy
);

// HR: publish a draft, publish a new version (employees acknowledge it
// again), archive
r.post("/policies/:id/publish", protect, managePolicies, policy.publishPolicy);
r.post("/policies/:id/versions", protect, managePolicies, policyUpload, policy.publishNewVersion);
r.patch("/policies/:id/archive", protect, managePolicies, policy.archivePolicy);

// Acknowledging the current version (the employee) and who has / hasn't
// (HR, ?format=csv)
r.post("/policies/:id/acknowledge", protect, requirePermission("policy.read"), requireEmployeeProfile, policy.acknowledgePolicy);
r.get("/policies/:id/acknowledgements", protect, managePolicies, policy.acknowledgementReport);

// =====================================
// PERFORMANCE MANAGEMENT
// =====================================

// Legacy single ratings (daily by the manager, monthly by HR) stay
// readable. Daily entry is retired (410); HR's monthly rating remains.
const perfOwn = requirePermission("performance.own.read");
const perfTeamRead = requirePermission("performance.team.read");
const perfTeamSubmit = requirePermission("performance.team.submit");
const perfHr = requirePermission("performance.hr.manage");
r.get("/performance/manager/team", protect, perfTeamSubmit, requireEmployeeProfile, performance.getManagerTeam);
r.post("/performance/manager/daily", protect, perfTeamSubmit, performance.dailyReviewRetired);
r.get("/performance/manager/team-reviews", protect, perfTeamRead, requireEmployeeProfile, performance.getManagerTeamReviews);
r.get("/performance/hr/employees", protect, perfHr, performance.getHREmployees);
r.post("/performance/hr/monthly", protect, perfHr, performance.submitHRMonthlyReview);
r.get("/performance/hr/monthly", protect, perfHr, performance.getHRMonthlyReviews);
r.get("/performance/hr/daily", protect, perfHr, performance.getHRDailyReviews);
r.get("/performance/me", protect, perfOwn, requireEmployeeProfile, performance.getMyPerformance);

// Review cycle (performance/services/performanceRules.js): scope own /
// team (performance.team.read) / organisation (performance.hr.manage).
// A finaliser (performance.review.finalise) sees only reviews waiting for HR.
const perfRead = requireAnyPermission("performance.own.read", "performance.team.read", "performance.hr.manage", "performance.review.finalise");
const perfOpen = requireAnyPermission("performance.team.submit", "performance.hr.manage");
r.get("/performance/report", protect, requireAnyPermission("performance.team.read", "performance.hr.manage"), perfCycle.performanceReport);
r.get("/performance/reviews", protect, perfRead, perfCycle.listReviews);
r.post("/performance/reviews", protect, perfOpen, perfCycle.openReview);
r.post("/performance/reviews/bulk", protect, perfOpen, perfCycle.openReviewsInBulk);
r.get("/performance/reviews/:id", protect, perfRead, perfCycle.getReview);
r.patch("/performance/reviews/:id/self", protect, requirePermission("performance.self.submit"), requireEmployeeProfile, perfCycle.saveSelfAssessment);
r.patch("/performance/reviews/:id/evaluation", protect, perfOpen, perfCycle.saveEvaluation);
r.patch("/performance/reviews/:id/hr", protect, requireAnyPermission("performance.hr.manage", "performance.review.finalise"), perfCycle.hrReview);
r.patch("/performance/reviews/:id/cancel", protect, perfOpen, perfCycle.cancelReview);
r.patch("/performance/reviews/:id/plan", protect, perfOpen, perfCycle.updatePlan);
// =====================================
// ORGANIZATION — COMPANY MANAGEMENT
// HR ONLY
// =====================================

r.post(
  "/organization/companies",
  protect,
  hrOnly,
  manageCompany,
  organization.createCompany
);

r.get(
  "/organization/companies",
  protect,
  hrOnly,
  manageCompany,
  organization.listCompanies
);

r.get(
  "/organization/companies/:id",
  protect,
  hrOnly,
  manageCompany,
  organization.getCompany
);

r.put(
  "/organization/companies/:id",
  protect,
  hrOnly,
  manageCompany,
  organization.updateCompany
);

r.patch(
  "/organization/companies/:id/status",
  protect,
  hrOnly,
  manageCompany,
  organization.updateCompanyStatus
);

// =====================================
// ORGANIZATION — COMPANY PROFILE SECTIONS
// HR ONLY + organization.company.manage
// =====================================

r.put(
  "/organization/companies/:id/basic",
  protect,
  hrOnly,
  manageCompany,
  companyProfile.saveBasic
);

r.get(
  "/organization/companies/:id/legal",
  protect,
  hrOnly,
  manageCompany,
  companyProfile.getLegal
);

r.put(
  "/organization/companies/:id/legal",
  protect,
  hrOnly,
  manageCompany,
  companyProfile.saveLegal
);

r.get(
  "/organization/companies/:id/tax",
  protect,
  hrOnly,
  manageCompany,
  companyProfile.getTax
);

r.put(
  "/organization/companies/:id/tax",
  protect,
  hrOnly,
  manageCompany,
  companyProfile.saveTax
);

// Company documents: the single file store for the company profile.
r.post(
  "/organization/companies/:id/documents",
  protect,
  hrOnly,
  manageCompany,
  companyDocumentUpload,
  companyProfile.uploadDocument
);

r.get(
  "/organization/companies/:id/documents/:documentId/file",
  protect,
  hrOnly,
  manageCompany,
  companyProfile.downloadDocument
);

// 04 Bank accounts: maker-checker. Submitting needs manage; approving,
// rejecting and verifying need organization.company.approve, and the
// service refuses a reviewer who submitted the change.
// IFSC lookup: company bank accounts, and employee bank details on Create employee.
r.get(
  "/organization/ifsc/:ifsc",
  protect,
  requireAnyPermission("organization.company.manage", "employee.create"),
  companyProfile.ifscLookup
);
r.get(
  "/organization/banks",
  protect,
  requireAnyPermission("organization.company.manage", "employee.create"),
  companyProfile.listBanks
);
// Any signed-in user: the address form also serves employee and location addresses.
r.get("/organization/pincode/:pin", protect, companyProfile.pincodeLookup);
r.get("/organization/pincode/:pin/localities", protect, companyProfile.pincodeLocalities);

r.get("/organization/companies/:id/bank-accounts", protect, hrOnly, manageCompany, companyProfile.getBankAccounts);
r.post("/organization/companies/:id/bank-accounts", protect, hrOnly, manageCompany, companyProfile.createBankAccount);
r.put(
  "/organization/companies/:id/bank-accounts/:accountId",
  protect,
  hrOnly,
  manageCompany,
  companyProfile.updateBankAccount
);
// Only the requester can withdraw their pending request (checked in the service).
r.post(
  "/organization/companies/:id/bank-accounts/:accountId/withdraw",
  protect,
  hrOnly,
  manageCompany,
  companyProfile.withdrawBankRequest
);

// Close = a request like any edit; approving it marks the account closed.
r.post(
  "/organization/companies/:id/bank-accounts/:accountId/close",
  protect,
  hrOnly,
  manageCompany,
  companyProfile.closeBankAccount
);
r.post(
  "/organization/companies/:id/bank-accounts/:accountId/approve",
  protect,
  hrOnly,
  approveCompany,
  companyProfile.approveBankAccount
);
r.post(
  "/organization/companies/:id/bank-accounts/:accountId/reject",
  protect,
  hrOnly,
  approveCompany,
  companyProfile.rejectBankAccount
);
r.post(
  "/organization/companies/:id/bank-accounts/:accountId/verify",
  protect,
  hrOnly,
  approveCompany,
  companyProfile.verifyBankAccount
);

// 05 Portal credentials (no passwords). Every GET is audit-logged.
r.get("/organization/companies/:id/portals", protect, hrOnly, manageCompany, companyProfile.getPortals);
r.put("/organization/companies/:id/portals", protect, hrOnly, manageCompany, companyProfile.savePortals);

// 06 Signatories, 07 Contact, 09 Settings.
r.get("/organization/companies/:id/signatories", protect, hrOnly, manageCompany, companyProfile.getSignatories);
r.put("/organization/companies/:id/signatories", protect, hrOnly, manageCompany, companyProfile.saveSignatories);
// DSC secrets: dsc.secret.read (nobody by default; grantPermission.js) and
// the user's password again; every reveal is audited.
r.post(
  "/organization/companies/:id/dscs/:dscId/reveal",
  protect,
  hrOnly,
  manageCompany,
  requirePermission("dsc.secret.read"),
  companyProfile.revealDscSecret
);
r.post("/organization/companies/:id/dscs/:dscId/clear-download-key", protect, hrOnly, manageCompany, companyProfile.clearDscDownloadKey);
// DSC custody: HR issues, cancels a pending issue, accepts a return.
r.post("/organization/companies/:id/dscs/:dscId/issue", protect, hrOnly, manageCompany, companyProfile.issueDsc);
r.post("/organization/companies/:id/dscs/:dscId/cancel-issue", protect, hrOnly, manageCompany, companyProfile.cancelDscIssue);
r.post("/organization/companies/:id/dscs/:dscId/accept-return", protect, hrOnly, manageCompany, companyProfile.acceptDscReturn);
// My DSCs: the employee accepts or declines an issue, and returns a DSC.
const ownDscs = requirePermission("dsc.own.manage");
r.get("/dscs/me", protect, ownDscs, requireEmployeeProfile, companyProfile.myDscs);
r.post("/dscs/:dscId/accept", protect, ownDscs, requireEmployeeProfile, companyProfile.acceptMyDsc);
r.post("/dscs/:dscId/decline", protect, ownDscs, requireEmployeeProfile, companyProfile.declineMyDsc);
r.post("/dscs/:dscId/return", protect, ownDscs, requireEmployeeProfile, companyProfile.returnMyDsc);
r.put("/organization/companies/:id/contact", protect, hrOnly, manageCompany, companyProfile.saveContact);
r.put("/organization/companies/:id/settings", protect, hrOnly, manageCompany, companyProfile.saveSettings);

// 08 Documents (upload and file download are above).
r.get("/organization/companies/:id/documents", protect, hrOnly, manageCompany, companyProfile.getDocuments);
r.put(
  "/organization/companies/:id/documents/:documentId",
  protect,
  hrOnly,
  manageCompany,
  companyProfile.updateDocument
);
r.post(
  "/organization/companies/:id/documents/:documentId/review",
  protect,
  hrOnly,
  manageCompany,
  companyProfile.reviewDocument
);
r.delete(
  "/organization/companies/:id/documents/:documentId",
  protect,
  hrOnly,
  manageCompany,
  companyProfile.deleteDocument
);

// Audit log.
r.get("/organization/companies/:id/audit", protect, hrOnly, manageCompany, companyProfile.getAuditLog);
// =====================================
// ORGANIZATION — BUSINESS UNIT MANAGEMENT
// HR ONLY
// =====================================

r.post(
  "/organization/business-units",
  protect,
  hrOnly,
  businessUnit.createBusinessUnit
);

r.get(
  "/organization/business-units",
  protect,
  hrOnly,
  businessUnit.listBusinessUnits
);

r.get(
  "/organization/business-units/:id",
  protect,
  hrOnly,
  businessUnit.getBusinessUnit
);

r.put(
  "/organization/business-units/:id",
  protect,
  hrOnly,
  businessUnit.updateBusinessUnit
);

r.patch(
  "/organization/business-units/:id/status",
  protect,
  hrOnly,
  businessUnit.updateBusinessUnitStatus
);

// =====================================
// ORGANIZATION — DEPARTMENT MANAGEMENT
// HR ONLY
// =====================================

r.post(
  "/organization/departments",
  protect,
  hrOnly,
  department.createDepartment
);

r.get(
  "/organization/departments",
  protect,
  hrOnly,
  department.listDepartments
);

r.get(
  "/organization/departments/:id",
  protect,
  hrOnly,
  department.getDepartment
);

r.put(
  "/organization/departments/:id",
  protect,
  hrOnly,
  department.updateDepartment
);

r.patch(
  "/organization/departments/:id/status",
  protect,
  hrOnly,
  department.updateDepartmentStatus
);

// =====================================
// ORGANIZATION — DESIGNATION MANAGEMENT
// HR ONLY
// =====================================

r.post(
  "/organization/designations",
  protect,
  hrOnly,
  designation.createDesignation
);

r.get(
  "/organization/designations",
  protect,
  hrOnly,
  designation.listDesignations
);

r.get(
  "/organization/designations/:id",
  protect,
  hrOnly,
  designation.getDesignation
);

r.put(
  "/organization/designations/:id",
  protect,
  hrOnly,
  designation.updateDesignation
);

r.patch(
  "/organization/designations/:id/status",
  protect,
  hrOnly,
  designation.updateDesignationStatus
);

// =====================================
// ORGANIZATION — JOB LEVEL MANAGEMENT
// HR ONLY
// =====================================

r.post(
  "/organization/job-levels",
  protect,
  hrOnly,
  jobLevel.createJobLevel
);

r.get(
  "/organization/job-levels",
  protect,
  hrOnly,
  jobLevel.listJobLevels
);

r.get(
  "/organization/job-levels/:id",
  protect,
  hrOnly,
  jobLevel.getJobLevel
);

r.put(
  "/organization/job-levels/:id",
  protect,
  hrOnly,
  jobLevel.updateJobLevel
);

r.patch(
  "/organization/job-levels/:id/status",
  protect,
  hrOnly,
  jobLevel.updateJobLevelStatus
);
// =====================================
// ORGANIZATION — LOCATION MANAGEMENT
// HR ONLY
// =====================================

r.post(
  "/organization/locations",
  protect,
  hrOnly,
  location.createLocation
);

r.get(
  "/organization/locations",
  protect,
  hrOnly,
  location.listLocations
);

r.get(
  "/organization/locations/:id",
  protect,
  hrOnly,
  location.getLocation
);

r.put(
  "/organization/locations/:id",
  protect,
  hrOnly,
  location.updateLocation
);

r.patch(
  "/organization/locations/:id/status",
  protect,
  hrOnly,
  location.updateLocationStatus
);
// =====================================
// ORGANIZATION — EMPLOYEE TRANSFERS
// organization.transfer.manage (HR by default; no team scope)
// =====================================

r.post(
  "/organization/transfers",
  protect,
  manageTransfers,
  employeeTransfer.createEmployeeTransfer
);
r.get(
  "/organization/transfers",
  protect,
   manageTransfers,
  employeeTransfer.listEmployeeTransfers
);

r.get(
  "/organization/transfers/:id",
  protect,
    manageTransfers,
  employeeTransfer.getEmployeeTransfer
);

r.patch(
  "/organization/transfers/:id/submit",
  protect,
    manageTransfers,
  employeeTransfer.submitEmployeeTransfer
);

r.patch(
  "/organization/transfers/:id/review",
  protect,
    manageTransfers,
  employeeTransfer.reviewEmployeeTransfer
);

r.patch(
  "/organization/transfers/:id/cancel",
  protect,
  manageTransfers,
  employeeTransfer.cancelEmployeeTransfer
);

r.patch(
  "/organization/transfers/:id/apply",
  protect,
  manageTransfers,
  employeeTransfer.applyEmployeeTransfer
);
// =====================================
// DASHBOARD
// =====================================
r.get(
  "/dashboard",
  protect,
  requirePermission("dashboard.read"),
  requireManagerProfile,
  dashboard
);
// Tasks, DARs, hours, help, productivity and reviews; each widget follows
// its own module's permissions and scope.
r.get("/dashboard/work", protect, requirePermission("dashboard.read"), workDashboard);

// ==================================================
// ACCESS CONTROL: roles (docs/ACCESS_CONTROL_PLAN.md)
// ==================================================
// System roles are read-only here (init:permissions manages them).
const readRoles = requirePermission("role.read");
const manageRoles = requirePermission("role.manage");
// The catalogue and the role list are also needed to give access.
const readRolesOrGiveAccess = requireAnyPermission("role.read", "user.access.manage");
r.get("/access/catalogue", protect, readRolesOrGiveAccess, roleControllers.catalogue);
// Role and user access changes together (read-only; both are append-only).
r.get("/access/audit", protect, readRoles, accessAudit);
r.get("/roles", protect, readRolesOrGiveAccess, roleControllers.listRoles);
r.get("/roles/:id", protect, readRoles, roleControllers.getRole);
r.get("/roles/:id/impact", protect, readRoles, roleControllers.roleImpact);
r.post("/roles", protect, manageRoles, roleControllers.createRole);
r.post("/roles/:id/copy", protect, manageRoles, roleControllers.copyRole);
r.put("/roles/:id", protect, manageRoles, roleControllers.updateRole);
r.post("/roles/:id/deactivate", protect, manageRoles, roleControllers.deactivateRole);
r.post("/roles/:id/activate", protect, manageRoles, roleControllers.activateRole);

// User access: roles, direct grants and denials of one user. Not on
// yourself; only what you hold; sensitive permissions need a reason.
const manageUserAccess = requirePermission("user.access.manage");
r.get("/access/users", protect, manageUserAccess, userAccessControllers.listUsers);
r.get("/access/users/:id", protect, manageUserAccess, userAccessControllers.getUserAccess);
r.post("/access/users/:id/changes", protect, manageUserAccess, userAccessControllers.changeUserAccess);

export default r;
