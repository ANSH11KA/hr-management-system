// Payslips (services/payslipService.js). Own: payslip.own.read. Any
// employee's: salary.read, payroll.manage or payroll.approve.
import { wrap } from "../../../shared/utils/wrap.js";
import * as payslips from "../services/payslipService.js";
import { getUserPermissionCodes } from "../../users/services/permissionService.js";

const sendPdf = (res, { buffer, fileName }) => {
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `attachment; filename="${fileName}"`);
  res.setHeader("Cache-Control", "private, no-store");
  res.send(buffer);
};

export const mine = wrap(async (req, res) => res.json(await payslips.myPayslips(req.employee)));

export const myPdf = wrap(async (req, res) => sendPdf(res, await payslips.payslipPdf(req.params.entryId, { employee: req.employee, own: true })));

export const forEmployee = wrap(async (req, res) => res.json(await payslips.employeePayslips(req.params.employeeId)));

export const anyPdf = wrap(async (req, res) => {
  const permissions = req.permissions || (await getUserPermissionCodes(req.user._id, { user: req.user }));
  sendPdf(res, await payslips.payslipPdf(req.params.entryId, { employee: req.employee, permissions }));
});
