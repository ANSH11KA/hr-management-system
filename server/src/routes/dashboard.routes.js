// Dashboards.
// Mounted from routes/index.js (order matters there).
import { Router } from "express";

import { protect } from "../middleware/auth.js";
import { requirePermission } from "../middleware/permission.js";
import { dashboard, workDashboard } from "../modules/dashboard/controllers/dashboard.js";
import { requireManagerProfile } from "./shared.js";

const r = Router();

// =====================================
// DASHBOARD
// =====================================
r.get(
  "/dashboard",
  protect,
  requirePermission("dashboard.read"),
  requireManagerProfile,
  dashboard
);
// Tasks, DARs, hours, help, productivity and reviews; each widget follows
// its own module's permissions and scope.
r.get("/dashboard/work", protect, requirePermission("dashboard.read"), workDashboard);

export default r;
