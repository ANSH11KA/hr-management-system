// Company payroll settings (payroll.manage): proration basis, rounding,
// pay day. services/payrollSettingsService.js.
import { wrap } from "../../../shared/utils/wrap.js";
import { getPayrollSettings, savePayrollSettings } from "../services/payrollSettingsService.js";
import Company from "../../organization/models/Company.js";

// GET /payroll/companies: id and name of the active companies, for the
// payroll pages' company picker (the company list itself is HR's).
export const companies = wrap(async (req, res) => {
  const list = await Company.find({ isActive: { $ne: false } }).select("name").sort({ name: 1 }).lean();
  res.json({ companies: list.map((c) => ({ _id: c._id, name: c.name })) });
});

// GET /payroll/settings/:companyId
export const getSettings = wrap(async (req, res) => {
  res.json(await getPayrollSettings(req.params.companyId));
});

// PUT /payroll/settings/:companyId { prorationBasis, rounding, paymentDay }
export const updateSettings = wrap(async (req, res) => {
  const out = await savePayrollSettings(req.params.companyId, req.body, req.user);
  res.json({ message: out.changed ? "Payroll settings saved." : "Nothing changed.", ...out });
});
