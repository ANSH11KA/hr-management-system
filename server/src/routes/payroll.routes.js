// Payroll: salaries, structures, statutory rules, runs, TDS, reports, payslips.
// Mounted from routes/index.js (order matters there).
import { Router } from "express";

import { protect, requireEmployeeProfile } from "../middleware/auth.js";
import { requireAnyPermission, requirePermission } from "../middleware/permission.js";
import * as payroll from "../modules/payroll/controllers/payroll.js";
import * as payrollSettings from "../modules/payroll/controllers/payrollSettings.js";
import * as salaryComponents from "../modules/payroll/controllers/salaryComponents.js";
import * as statutoryRules from "../modules/payroll/controllers/statutoryRules.js";
import * as salaryStructures from "../modules/payroll/controllers/salaryStructures.js";
import * as payrollRuns from "../modules/payroll/controllers/payrollRuns.js";
import * as payrollTds from "../modules/payroll/controllers/payrollTds.js";
import * as payslips from "../modules/payroll/controllers/payslips.js";
import * as payrollReports from "../modules/payroll/controllers/payrollReports.js";

const r = Router();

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

export default r;
