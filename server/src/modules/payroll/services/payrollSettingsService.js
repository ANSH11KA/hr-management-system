// Company payroll settings: read with defaults, save with history.
import Company from "../../organization/models/Company.js";
import PayrollSettings from "../models/PayrollSettings.js";
import { objectId } from "../../../shared/validation/inputs.js";
import { effectiveSettings, normalisePayrollSettings, settingsChanges } from "./payrollSettingsRules.js";

// fields: per-field messages (sent to the client by the error handler).
const fail = (statusCode, message, fields) => Object.assign(new Error(message), { statusCode, ...(fields ? { fields } : {}) });

const companyOr404 = async (companyId) => {
  objectId(companyId, { label: "Company", required: true });
  const company = await Company.findById(companyId).select("name").lean();
  if (!company) throw fail(404, "Company not found.");
  return company;
};

export const getPayrollSettings = async (companyId) => {
  const company = await companyOr404(companyId);
  const stored = await PayrollSettings.findOne({ company: company._id }).populate("history.by", "name").lean();
  return { company: { _id: company._id, name: company.name }, settings: effectiveSettings(stored), saved: Boolean(stored), history: stored?.history || [] };
};

// For the payroll run (no history).
export const settingsForCompany = async (companyId) => effectiveSettings(await PayrollSettings.findOne({ company: companyId }).select("prorationBasis rounding paymentDay mode deductAbsences").lean());

export const savePayrollSettings = async (companyId, body, user) => {
  const company = await companyOr404(companyId);
  const { errors, values } = normalisePayrollSettings(body);
  if (Object.keys(errors).length) throw fail(400, "Please correct the payroll settings.", errors);
  if (!Object.keys(values).length) throw fail(400, "No changes provided.");
  const stored = await PayrollSettings.findOne({ company: company._id }).lean();
  const before = effectiveSettings(stored);
  const after = { ...before, ...values };
  const changes = settingsChanges(before, after);
  if (!changes.length) return { changed: false, settings: before };
  await PayrollSettings.updateOne(
    { company: company._id },
    { $set: after, $push: { history: { at: new Date(), by: user._id, changes } }, $setOnInsert: { company: company._id } },
    { upsert: true }
  );
  return { changed: true, settings: after };
};
