// Employees: drafts, records, documents, lifecycle, history, exit clearance.
// Mounted from routes/index.js (order matters there).
import { Router } from "express";

import { protect, requireEmployeeProfile } from "../middleware/auth.js";
import { requireAnyPermission, requirePermission } from "../middleware/permission.js";
import { employeeUpload } from "../middleware/employeeUpload.js";
import * as emp from "../modules/employees/controllers/employee.js";
import * as employeeDraft from "../modules/employees/controllers/employeeDraft.js";
import * as background from "../modules/employees/controllers/employeeBackground.js";
import { requireManagerProfile } from "./shared.js";

const r = Router();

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

// Education, emergency contacts, previous employment, references: HR and
// the employee only (never managers). The employee may change only their
// emergency contacts.
r.get("/employees/me/background", protect, requireEmployeeProfile, background.getMine);
r.put("/employees/me/emergency-contacts", protect, requireEmployeeProfile, background.saveMyContacts);
// The resume: one current file. The employee may replace or remove their
// own (HR is told); HR does it for anyone.
r.get("/employees/me/resume", protect, requireEmployeeProfile, background.getMyResume);
r.put("/employees/me/resume", protect, requireEmployeeProfile, employeeUpload, background.putMyResume);
r.delete("/employees/me/resume", protect, requireEmployeeProfile, background.deleteMyResume);
r.put("/employees/:id/resume", protect, requirePermission("employee.update"), employeeUpload, background.putResume);
r.delete("/employees/:id/resume", protect, requirePermission("employee.update"), background.deleteResume);
r.get("/employees/:id/background", protect, requirePermission("employee.profile.read"), background.get);
r.put("/employees/:id/background", protect, requirePermission("employee.update"), background.save);
r.post("/employees/:id/background/documents", protect, requirePermission("employee.update"), employeeUpload, background.addDocument);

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

export default r;
