import { wrap } from "../../../shared/utils/wrap.js";
import * as roles from "../services/roleService.js";

// The acting user with their effective permission codes (set by the
// permission middleware), for the "only what you hold" rule.
export const actorOf = (req) => ({ ...(req.user?.toObject?.() ?? req.user), permissions: req.permissions || [] });

export const catalogue = wrap(async (req, res) => res.json(roles.catalogue()));
export const listRoles = wrap(async (req, res) => res.json(await roles.listRoles()));
export const getRole = wrap(async (req, res) => res.json(await roles.getRole(req.params.id)));
export const roleImpact = wrap(async (req, res) => res.json(await roles.roleImpact(req.params.id)));
export const createRole = wrap(async (req, res) => res.status(201).json(await roles.createRole(req.body, actorOf(req))));
export const copyRole = wrap(async (req, res) => res.status(201).json(await roles.copyRole(req.params.id, req.body, actorOf(req))));
export const updateRole = wrap(async (req, res) => res.json(await roles.updateRole(req.params.id, req.body, actorOf(req))));
export const deactivateRole = wrap(async (req, res) => res.json(await roles.setRoleActive(req.params.id, false, req.body, actorOf(req))));
export const activateRole = wrap(async (req, res) => res.json(await roles.setRoleActive(req.params.id, true, req.body, actorOf(req))));
