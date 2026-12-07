// Salary components per company: seeded on first use, then configured.
import Company from "../../organization/models/Company.js";
import SalaryComponent from "../models/SalaryComponent.js";
import { objectId } from "../../../shared/validation/inputs.js";
import { DEFAULT_COMPONENTS, componentChanges, normaliseComponent, sortComponents } from "./componentRules.js";

const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });

const companyOr404 = async (companyId) => {
  objectId(companyId, { label: "Company", required: true });
  const company = await Company.findById(companyId).select("name").lean();
  if (!company) throw fail(404, "Company not found.");
  return company;
};

// Adds any default component the company doesn't have yet (by code).
// Idempotent: an upsert per code, never changing an existing one.
export const ensureDefaultComponents = async (companyId) => {
  const existing = await SalaryComponent.find({ company: companyId }).select("code").lean();
  const have = new Set(existing.map((item) => item.code));
  const missing = DEFAULT_COMPONENTS.filter((item) => !have.has(item.code));
  if (!missing.length) return 0;
  await SalaryComponent.bulkWrite(
    missing.map((item) => ({
      updateOne: {
        filter: { company: companyId, code: item.code },
        update: { $setOnInsert: { ...item, company: companyId, history: [{ action: "seeded", at: new Date(), by: null, changes: [] }] } },
        upsert: true,
      },
    })),
    { ordered: false }
  );
  return missing.length;
};

export const componentsFor = async (companyId, { activeOnly = false } = {}) => {
  await ensureDefaultComponents(companyId);
  const filter = { company: companyId, ...(activeOnly ? { active: true } : {}) };
  return sortComponents(await SalaryComponent.find(filter).select("-history").lean());
};

export const listComponents = async (companyId) => {
  const company = await companyOr404(companyId);
  return { company, components: await componentsFor(company._id) };
};

export const getComponent = async (id) => {
  objectId(id, { label: "Component", required: true });
  const component = await SalaryComponent.findById(id).populate("history.by", "name").lean();
  if (!component) throw fail(404, "Component not found.");
  return component;
};

export const createComponent = async (companyId, body, user) => {
  const company = await companyOr404(companyId);
  const values = normaliseComponent(body);
  await ensureDefaultComponents(company._id);
  if (await SalaryComponent.exists({ company: company._id, code: values.code })) throw fail(409, `A component with code ${values.code} already exists.`);
  const count = await SalaryComponent.countDocuments({ company: company._id });
  const component = await SalaryComponent.create({
    ...values,
    company: company._id,
    order: (count + 1) * 10,
    history: [{ action: "created", at: new Date(), by: user._id, changes: [] }],
  });
  return component.toObject();
};

export const updateComponent = async (id, body, user) => {
  objectId(id, { label: "Component", required: true });
  const existing = await SalaryComponent.findById(id).lean();
  if (!existing) throw fail(404, "Component not found.");
  const values = normaliseComponent(body, existing);
  const changes = componentChanges(existing, values);
  if (!changes.length) return { changed: false, component: existing };
  const component = await SalaryComponent.findByIdAndUpdate(
    id,
    { $set: values, $push: { history: { action: "updated", at: new Date(), by: user._id, changes } } },
    { returnDocument: "after", runValidators: true }
  ).lean();
  return { changed: true, component };
};
