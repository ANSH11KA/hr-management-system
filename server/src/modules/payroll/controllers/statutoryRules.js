// Statutory rule sets (services/statutoryService.js). Viewing: anyone who
// can view the payroll setup; adding and editing: payroll.manage;
// verifying: payroll.manage or payroll.approve, not the last editor.
import { wrap } from "../../../shared/utils/wrap.js";
import * as statutory from "../services/statutoryService.js";

export const list = wrap(async (req, res) => res.json(await statutory.listRules(req.query)));
export const get = wrap(async (req, res) => res.json({ rule: await statutory.getRule(req.params.id) }));

export const create = wrap(async (req, res) => {
  const rule = await statutory.createRule(req.body, req.user);
  res.status(201).json({ message: "Rule added. It is not verified yet.", rule });
});

export const update = wrap(async (req, res) => {
  const out = await statutory.updateRule(req.params.id, req.body, req.user);
  res.json({ message: out.changed ? "Rule saved. It needs verifying again." : "Nothing changed.", ...out });
});

export const verify = wrap(async (req, res) => {
  const rule = await statutory.verifyRule(req.params.id, req.body, req.user);
  res.json({ message: "Rule verified.", rule });
});
