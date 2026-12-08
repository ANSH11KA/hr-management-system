// Attendance: check-in/out, lunch, reports, regularisation, manual entry.
// Mounted from routes/index.js (order matters there).
import { Router } from "express";

import { protect, requireEmployeeProfile } from "../middleware/auth.js";
import { requireAnyPermission, requirePermission } from "../middleware/permission.js";
import * as att from "../modules/attendance/controllers/attendance.js";
import * as regularisation from "../modules/attendance/controllers/regularisation.js";
import { requireManagerProfile } from "./shared.js";

const r = Router();

// =====================================
// ATTENDANCE MANAGEMENT
// =====================================

// Check in
r.post(
  "/attendance/check-in",
  protect,
  requirePermission("attendance.check_in"),
  requireEmployeeProfile,
  att.checkIn
);

// Check out
r.post(
  "/attendance/check-out",
  protect,
  requirePermission("attendance.check_out"),
  requireEmployeeProfile,
  att.checkOut
);

// Own attendance history
r.get(
  "/attendance/me",
  protect,
  requirePermission("attendance.own.read"),
  requireEmployeeProfile,
  att.myHistory
);

// Organization attendance (attendance.org.read) or team attendance
// (attendance.team.read: direct and indirect reports)
r.get(
  "/attendance",
  protect,
  requireAnyPermission("attendance.org.read", "attendance.team.read"),
  requireManagerProfile,
  att.listAll
);

// Monthly report (muster roll and totals), same scope as above
r.get(
  "/attendance/reports/monthly",
  protect,
  requireAnyPermission("attendance.org.read", "attendance.team.read"),
  requireManagerProfile,
  att.monthlyReport
);

// Start lunch break
r.post(
  "/attendance/lunch-out",
  protect,
  requirePermission("attendance.lunch"),
  requireEmployeeProfile,
  att.lunchOut
);

// End lunch break
r.post(
  "/attendance/lunch-in",
  protect,
  requirePermission("attendance.lunch"),
  requireEmployeeProfile,
  att.lunchIn
);

// Regularisation: correct a past day (own requests; reviewers approve)
const regulariseOwn = requirePermission("attendance.regularise");
const reviewRegularisations = requirePermission("attendance.regularisation.review");
r.post("/attendance/regularisations", protect, regulariseOwn, requireEmployeeProfile, regularisation.create);
r.get("/attendance/regularisations/me", protect, regulariseOwn, requireEmployeeProfile, regularisation.mine);
r.patch("/attendance/regularisations/:id/cancel", protect, regulariseOwn, requireEmployeeProfile, regularisation.cancel);
r.get("/attendance/regularisations", protect, reviewRegularisations, regularisation.list);
r.patch("/attendance/regularisations/:id/review", protect, reviewRegularisations, regularisation.review);

// HR enters a day for an employee (recorded as an approved regularisation)
r.post("/attendance/manual-entries", protect, requirePermission("attendance.manual_entry"), regularisation.manualEntry);

export default r;
