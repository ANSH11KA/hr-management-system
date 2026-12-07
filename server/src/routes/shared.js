// Middleware shared by several route files (routes/*.routes.js).

import { authorize } from "../middleware/auth.js";
import { createUpload } from "../middleware/uploadFactory.js";
import { requirePermission } from "../middleware/permission.js";
import { POLICY_UPLOAD_DIR } from "../modules/policies/services/policyService.js";
import * as companyProfile from "../modules/organization/controllers/companyProfile.js";

export const admin = authorize("hr");

export const hrOnly = authorize("hr");

export const managerOnly = authorize("manager");

export const managerOrEmployee = authorize("manager", "employee");

export const adminOrManager = authorize("hr", "manager");

// Company Profile: HR role AND the RBAC permission (spec §7).
export const manageCompany = requirePermission("organization.company.manage");

export const approveCompany = requirePermission("organization.company.approve");

export const companyDocumentUpload = createUpload({ subdir: companyProfile.COMPANY_DOCUMENT_DIR }).single("file");

// Require employee profile for managers.
// Admin accounts do not require an employee profile.
// Leave readers and reviewers without organisation scope (leave.org.read)
// act on their team, which needs their employee profile. From
// permissions, not role names; the route's permission middleware runs
// first and sets req.permissions.
export const requireManagerProfile = (req, res, next) => {
  if (!(req.permissions || []).includes("leave.org.read") && !req.employee) {
    return res.status(403).json({
      message: "Manager employee profile not found. Please contact HR.",
    });
  }

  next();
};

// Transfers and promotions: organization.transfer.manage (HR by default).
export const manageTransfers = requirePermission("organization.transfer.manage");

export const manageAnnouncements = requirePermission("announcement.manage");

export const managePolicies = requirePermission("policy.manage");

// Policy documents: PDF only, field "document" (as before).
export const policyUpload = createUpload({ subdir: POLICY_UPLOAD_DIR, allowedTypes: ["application/pdf"], typeError: "Only PDF documents are allowed." }).single("document");
