// Every API route, one file per module (routes/<module>.routes.js),
// mounted here in order: a request goes to the first route that matches,
// so keep this order (test/routeTable.test.js checks the route table).
import { Router } from "express";

import authRoutes from "./auth.routes.js";
import employeesRoutes from "./employees.routes.js";
import attendanceRoutes from "./attendance.routes.js";
import holidaysRoutes from "./holidays.routes.js";
import shiftsRoutes from "./shifts.routes.js";
import tasksRoutes from "./tasks.routes.js";
import teamHelpRoutes from "./teamHelp.routes.js";
import dailyReportsRoutes from "./dailyReports.routes.js";
import workBreakdownRoutes from "./workBreakdown.routes.js";
import leaveRoutes from "./leave.routes.js";
import payrollRoutes from "./payroll.routes.js";
import notificationsRoutes from "./notifications.routes.js";
import announcementsRoutes from "./announcements.routes.js";
import policiesRoutes from "./policies.routes.js";
import performanceRoutes from "./performance.routes.js";
import organizationRoutes from "./organization.routes.js";
import dashboardRoutes from "./dashboard.routes.js";
import accessRoutes from "./access.routes.js";
import celebrationsRoutes from "./celebrations.routes.js";
import storageRoutes from "./storage.routes.js";

const r = Router();

r.use(authRoutes);
r.use(employeesRoutes);
r.use(attendanceRoutes);
r.use(holidaysRoutes);
r.use(shiftsRoutes);
r.use(tasksRoutes);
r.use(teamHelpRoutes);
r.use(dailyReportsRoutes);
r.use(workBreakdownRoutes);
r.use(leaveRoutes);
r.use(payrollRoutes);
r.use(notificationsRoutes);
r.use(announcementsRoutes);
r.use(policiesRoutes);
r.use(performanceRoutes);
r.use(organizationRoutes);
r.use(dashboardRoutes);
r.use(accessRoutes);
r.use(celebrationsRoutes);
r.use(storageRoutes);

export default r;
