// Salary components (services/componentService.js). Viewing: salary.read,
// salary.manage or payroll.manage; changing: salary.manage.
import { wrap } from "../../../shared/utils/wrap.js";
import * as components from "../services/componentService.js";

// GET /payroll/components/:companyId
export const list = wrap(async (req, res) => res.json(await components.listComponents(req.params.companyId)));

// GET /payroll/component/:id (with its history)
export const get = wrap(async (req, res) => res.json({ component: await components.getComponent(req.params.id) }));

// POST /payroll/components/:companyId
export const create = wrap(async (req, res) => {
  const component = await components.createComponent(req.params.companyId, req.body, req.user);
  res.status(201).json({ message: "Component added.", component });
});

// PUT /payroll/component/:id
export const update = wrap(async (req, res) => {
  const out = await components.updateComponent(req.params.id, req.body, req.user);
  res.json({ message: out.changed ? "Component saved." : "Nothing changed.", ...out });
});
