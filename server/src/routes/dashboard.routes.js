// Dashboards.
// Mounted from routes/index.js (order matters there).
import { Router } from "express";

import { protect, requireEmployeeProfile } from "../middleware/auth.js";
import { requirePermission } from "../middleware/permission.js";
import { calendar, dashboard, myHome, overview, workDashboard } from "../modules/dashboard/controllers/dashboard.js";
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
// Employee version: the signed-in employee's own month only (attendance,
// leave, own important tasks, holidays, announcements); attendance.own.read
// is checked in the service.
r.get("/dashboard/me", protect, requirePermission("dashboard.read"), requireEmployeeProfile, myHome);

export default r;
