// Organization: companies and their profile, business units, departments, designations, job levels, locations, transfers.
// Mounted from routes/index.js (order matters there).
import { Router } from "express";

import { protect, requireEmployeeProfile } from "../middleware/auth.js";
import { requireAnyPermission, requirePermission } from "../middleware/permission.js";
import * as organization from "../modules/organization/controllers/organization.js";
import * as companyProfile from "../modules/organization/controllers/companyProfile.js";
import * as businessUnit from "../modules/organization/controllers/businessUnit.js";
import * as department from "../modules/organization/controllers/department.js";
import * as designation from "../modules/organization/controllers/designation.js";
import * as jobLevel from "../modules/organization/controllers/jobLevel.js";
import * as location from "../modules/organization/controllers/location.js";
import * as employeeTransfer from "../modules/organization/controllers/employeeTransfer.js";
import { hrOnly, manageCompany, approveCompany, companyDocumentUpload, manageTransfers } from "./shared.js";

const r = Router();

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
// Organisation master data: each area has its own permission (HR holds all
// five by default), so a custom role can be given one of them.
const manageBusinessUnits = requirePermission("organization.business_unit.manage");
const manageDepartments = requirePermission("organization.department.manage");
const manageDesignations = requirePermission("organization.designation.manage");
const manageJobLevels = requirePermission("organization.job_level.manage");
const manageLocations = requirePermission("organization.location.manage");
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
  manageBusinessUnits,
  businessUnit.createBusinessUnit
);

r.get(
  "/organization/business-units",
  protect,
  manageBusinessUnits,
  businessUnit.listBusinessUnits
);

r.get(
  "/organization/business-units/:id",
  protect,
  manageBusinessUnits,
  businessUnit.getBusinessUnit
);

r.put(
  "/organization/business-units/:id",
  protect,
  manageBusinessUnits,
  businessUnit.updateBusinessUnit
);

r.patch(
  "/organization/business-units/:id/status",
  protect,
  manageBusinessUnits,
  businessUnit.updateBusinessUnitStatus
);

// =====================================
// ORGANIZATION — DEPARTMENT MANAGEMENT
// HR ONLY
// =====================================

r.post(
  "/organization/departments",
  protect,
  manageDepartments,
  department.createDepartment
);

r.get(
  "/organization/departments",
  protect,
  manageDepartments,
  department.listDepartments
);

r.get(
  "/organization/departments/:id",
  protect,
  manageDepartments,
  department.getDepartment
);

r.put(
  "/organization/departments/:id",
  protect,
  manageDepartments,
  department.updateDepartment
);

r.patch(
  "/organization/departments/:id/status",
  protect,
  manageDepartments,
  department.updateDepartmentStatus
);

// =====================================
// ORGANIZATION — DESIGNATION MANAGEMENT
// HR ONLY
// =====================================

r.post(
  "/organization/designations",
  protect,
  manageDesignations,
  designation.createDesignation
);

r.get(
  "/organization/designations",
  protect,
  manageDesignations,
  designation.listDesignations
);

r.get(
  "/organization/designations/:id",
  protect,
  manageDesignations,
  designation.getDesignation
);

r.put(
  "/organization/designations/:id",
  protect,
  manageDesignations,
  designation.updateDesignation
);

r.patch(
  "/organization/designations/:id/status",
  protect,
  manageDesignations,
  designation.updateDesignationStatus
);

// =====================================
// ORGANIZATION — JOB LEVEL MANAGEMENT
// HR ONLY
// =====================================

r.post(
  "/organization/job-levels",
  protect,
  manageJobLevels,
  jobLevel.createJobLevel
);

r.get(
  "/organization/job-levels",
  protect,
  manageJobLevels,
  jobLevel.listJobLevels
);

r.get(
  "/organization/job-levels/:id",
  protect,
  manageJobLevels,
  jobLevel.getJobLevel
);

r.put(
  "/organization/job-levels/:id",
  protect,
  manageJobLevels,
  jobLevel.updateJobLevel
);

r.patch(
  "/organization/job-levels/:id/status",
  protect,
  manageJobLevels,
  jobLevel.updateJobLevelStatus
);
// =====================================
// ORGANIZATION — LOCATION MANAGEMENT
// HR ONLY
// =====================================

r.post(
  "/organization/locations",
  protect,
  manageLocations,
  location.createLocation
);

r.get(
  "/organization/locations",
  protect,
  manageLocations,
  location.listLocations
);

r.get(
  "/organization/locations/:id",
  protect,
  manageLocations,
  location.getLocation
);

r.put(
  "/organization/locations/:id",
  protect,
  manageLocations,
  location.updateLocation
);

r.patch(
  "/organization/locations/:id/status",
  protect,
  manageLocations,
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

export default r;
