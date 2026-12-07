// Company payroll settings (payroll.manage): proration basis, rounding,
// pay day. services/payrollSettingsService.js.
import { wrap } from "../../../shared/utils/wrap.js";
import { getPayrollSettings, savePayrollSettings } from "../services/payrollSettingsService.js";

// GET /payroll/settings/:companyId
export const getSettings = wrap(async (req, res) => {
  res.json(await getPayrollSettings(req.params.companyId));
});

// PUT /payroll/settings/:companyId { prorationBasis, rounding, paymentDay }
export const updateSettings = wrap(async (req, res) => {
  const out = await savePayrollSettings(req.params.companyId, req.body, req.user);
  res.json({ message: out.changed ? "Payroll settings saved." : "Nothing changed.", ...out });
});
