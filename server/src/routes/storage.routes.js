// File storage: the space uploaded files use (shared/storage/fileStore.js).
// Mounted from routes/index.js (order matters there).
import { Router } from "express";

import { protect } from "../middleware/auth.js";
import { requireAnyPermission } from "../middleware/permission.js";
import { getStorageUsage } from "../modules/files/controllers/storageUsage.js";

const r = Router();

// HR: the people who upload most and manage access. Numbers only.
r.get(
  "/storage/usage",
  protect,
  requireAnyPermission("user.access.manage", "employee.create", "organization.company.manage"),
  getStorageUsage
);

export default r;
