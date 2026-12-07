// Access control: roles, user access, audit.
// Mounted from routes/index.js (order matters there).
import { Router } from "express";

import { protect } from "../middleware/auth.js";
import { requireAnyPermission, requirePermission } from "../middleware/permission.js";
import { accessAudit } from "../modules/users/controllers/accessAudit.js";
import * as roleControllers from "../modules/users/controllers/roles.js";
import * as userAccessControllers from "../modules/users/controllers/userAccess.js";

const r = Router();

// ==================================================
// ACCESS CONTROL: roles (docs/ACCESS_CONTROL_PLAN.md)
// ==================================================
// System roles are read-only here (init:permissions manages them).
const readRoles = requirePermission("role.read");
const manageRoles = requirePermission("role.manage");
// The catalogue and the role list are also needed to give access.
const readRolesOrGiveAccess = requireAnyPermission("role.read", "user.access.manage");
r.get("/access/catalogue", protect, readRolesOrGiveAccess, roleControllers.catalogue);
// Role and user access changes together (read-only; both are append-only).
r.get("/access/audit", protect, readRoles, accessAudit);
r.get("/roles", protect, readRolesOrGiveAccess, roleControllers.listRoles);
r.get("/roles/:id", protect, readRoles, roleControllers.getRole);
r.get("/roles/:id/impact", protect, readRoles, roleControllers.roleImpact);
r.post("/roles", protect, manageRoles, roleControllers.createRole);
r.post("/roles/:id/copy", protect, manageRoles, roleControllers.copyRole);
r.put("/roles/:id", protect, manageRoles, roleControllers.updateRole);
r.post("/roles/:id/deactivate", protect, manageRoles, roleControllers.deactivateRole);
r.post("/roles/:id/activate", protect, manageRoles, roleControllers.activateRole);

// User access: roles, direct grants and denials of one user. Not on
// yourself; only what you hold; sensitive permissions need a reason.
const manageUserAccess = requirePermission("user.access.manage");
r.get("/access/users", protect, manageUserAccess, userAccessControllers.listUsers);
r.get("/access/users/:id", protect, manageUserAccess, userAccessControllers.getUserAccess);
r.post("/access/users/:id/changes", protect, manageUserAccess, userAccessControllers.changeUserAccess);

export default r;
