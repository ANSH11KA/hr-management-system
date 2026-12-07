// Salary structure templates per company.
import Company from "../../organization/models/Company.js";
import SalaryTemplate from "../models/SalaryTemplate.js";
import { objectId } from "../../../shared/validation/inputs.js";
import { componentsFor } from "./componentService.js";
import { normaliseTemplate } from "./structureRules.js";

const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });

const companyOr404 = async (companyId) => {
  objectId(companyId, { label: "Company", required: true });
  const company = await Company.findById(companyId).select("name").lean();
  if (!company) throw fail(404, "Company not found.");
  return company;
};

export const listTemplates = async (companyId) => {
  const company = await companyOr404(companyId);
  const templates = await SalaryTemplate.find({ company: company._id }).select("-history").sort({ active: -1, isDefault: -1, name: 1 }).lean();
  return { company, templates };
};

export const getTemplate = async (id) => {
  objectId(id, { label: "Structure", required: true });
  const template = await SalaryTemplate.findById(id).populate("history.by", "name").lean();
  if (!template) throw fail(404, "Salary structure not found.");
  return template;
};

export const createTemplate = async (companyId, body, user) => {
  const company = await companyOr404(companyId);
  const values = normaliseTemplate(body, await componentsFor(company._id));
  const first = !(await SalaryTemplate.exists({ company: company._id }));
  const template = await SalaryTemplate.create({
    ...values,
    company: company._id,
    isDefault: first,
    history: [{ action: "created", at: new Date(), by: user._id }],
  });
  return template.toObject();
};

// Editing a template changes only future assignments: existing ones keep
// their own copy of the lines.
export const updateTemplate = async (id, body, user) => {
  const existing = await getTemplate(id);
  const values = normaliseTemplate({ name: existing.name, description: existing.description, lines: existing.lines, ...body }, await componentsFor(existing.company));
  return SalaryTemplate.findByIdAndUpdate(id, { $set: values, $push: { history: { action: "updated", at: new Date(), by: user._id } } }, { returnDocument: "after", runValidators: true })
    .select("-history")
    .lean();
};

export const setTemplateState = async (id, action, user) => {
  const existing = await getTemplate(id);
  if (action === "make_default") {
    if (!existing.active) throw fail(409, "Restore this structure before making it the default.");
    await SalaryTemplate.updateMany({ company: existing.company, _id: { $ne: existing._id } }, { $set: { isDefault: false } });
    return SalaryTemplate.findByIdAndUpdate(id, { $set: { isDefault: true }, $push: { history: { action: "made_default", at: new Date(), by: user._id } } }, { returnDocument: "after" }).select("-history").lean();
  }
  if (action === "archive") {
    if (existing.isDefault) throw fail(409, "Make another structure the default before archiving this one.");
    return SalaryTemplate.findByIdAndUpdate(id, { $set: { active: false }, $push: { history: { action: "archived", at: new Date(), by: user._id } } }, { returnDocument: "after" }).select("-history").lean();
  }
  if (action === "restore") {
    return SalaryTemplate.findByIdAndUpdate(id, { $set: { active: true }, $push: { history: { action: "restored", at: new Date(), by: user._id } } }, { returnDocument: "after" }).select("-history").lean();
  }
  throw fail(400, "Action must be make_default, archive or restore.");
};
