import { wrap } from "../../../shared/utils/wrap.js";
import * as access from "../services/userAccessService.js";

export const listUsers = wrap(async (req, res) => res.json(await access.listUsers(req.query)));
export const getUserAccess = wrap(async (req, res) => res.json(await access.getUserAccess(req.params.id)));

// POST /access/users/:id/changes { action, roleId?, permission?, reason? }
export const changeUserAccess = wrap(async (req, res) => {
  const body = req.body || {};
  const out = await access.applyAccessChange(
    { userId: req.params.id, action: body.action, roleId: body.roleId, permission: body.permission, reason: body.reason },
    { via: "screen", user: req.user, permissions: req.permissions || [] }
  );
  res.json(out);
});
