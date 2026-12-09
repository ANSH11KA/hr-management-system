// Dashboards.
// Mounted from routes/index.js (order matters there).
import { Router } from "express";

import { protect } from "../middleware/auth.js";
import { requirePermission } from "../middleware/permission.js";
import { calendar, dashboard, overview, workDashboard } from "../modules/dashboard/controllers/dashboard.js";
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
// Home dashboard: organisation or team scope from the attendance
// permissions (docs/HOME_DASHBOARD.md).
r.get("/dashboard/overview", protect, requirePermission("dashboard.read"), overview);
r.get("/dashboard/calendar", protect, requirePermission("dashboard.read"), calendar);

export default r;
