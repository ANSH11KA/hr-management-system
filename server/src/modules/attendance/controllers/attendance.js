import {
  checkInService,
  lunchOutService,
  lunchInService,
  checkOutService,
  myHistoryService,
  listAllService,
} from "../services/attendanceService.js";
import { loadShiftForEmployee, publicShift } from "../services/shiftRules.js";
import { buildMonthlyReport, monthlyReportCsv } from "../services/attendanceReport.js";
import { sendCsv } from "../../../shared/utils/csv.js";

import { wrap } from "../../../shared/utils/wrap.js";
// =====================================
// CHECK IN
// POST /api/attendance/check-in
// =====================================


export const checkIn = wrap(async (req, res) => {
  if (!req.employee) {
    return res.status(403).json({
      message: "Employee profile not found.",
    });
  }

  const result = await checkInService(req.employee);

  return res.status(result.statusCode).json(result.data);
});

// =====================================
// LUNCH OUT
// POST /api/attendance/lunch-out
// =====================================


export const lunchOut = wrap(async (req, res) => {
  if (!req.employee) {
    return res.status(403).json({
      message: "Employee profile not found.",
    });
  }

  const result = await lunchOutService(req.employee._id);

  return res.status(result.statusCode).json(result.data);
});

// =====================================
// LUNCH IN
// POST /api/attendance/lunch-in
// =====================================


export const lunchIn = wrap(async (req, res) => {
  if (!req.employee) {
    return res.status(403).json({
      message: "Employee profile not found.",
    });
  }

  const result = await lunchInService(req.employee._id);

  return res.status(result.statusCode).json(result.data);
});


// =====================================
// CHECK OUT
// POST /api/attendance/check-out
// =====================================

export const checkOut = wrap(async (req, res) => {
  if (!req.employee) {
    return res.status(403).json({
      message: "Employee profile not found.",
    });
  }

  const result = await checkOutService(req.employee._id);

  return res.status(result.statusCode).json(result.data);
});

// =====================================
// EMPLOYEE / MANAGER PERSONAL HISTORY
// GET /api/attendance/me
// =====================================

export const myHistory = wrap(async (req, res) => {
  if (!req.employee) {
    return res.status(403).json({
      message: "Employee profile not found.",
    });
  }

  const result = await myHistoryService(
    req.employee,
    req.query.month
  );

  if (result.statusCode !== 200) {
    return res.status(result.statusCode).json(result.data);
  }

  // The shift that applies today, for the page's targets.
  const shift = publicShift(await loadShiftForEmployee(req.employee));
  return res.json({ ...result.data, shift });
});

// =====================================
// ADMIN / MANAGER ORGANISATION ATTENDANCE
// GET /api/attendance
// =====================================

// =====================================
// MONTHLY REPORT
// GET /api/attendance/reports/monthly?month=YYYY-MM&company=&department=
// Scope as for /attendance: everyone (attendance.org.read) or the user's
// direct and indirect reports (attendance.team.read).
// =====================================

// ?format=csv downloads it (attendance-YYYY-MM.csv).
export const monthlyReport = wrap(async (req, res) => {
  const scope = (req.permissions || []).includes("attendance.org.read") ? "org" : "team";
  const report = await buildMonthlyReport(req.query, { scope, managerEmployeeId: req.employee?._id || null });
  if (req.query.format === "csv") return sendCsv(res, `attendance-${report.month}.csv`, monthlyReportCsv(report));
  res.json(report);
});

export const listAll = wrap(async (req, res) => {
  // Scope from permissions (set by requireAnyPermission): everyone with
  // attendance.org.read, otherwise the user's direct and indirect reports.
  const scope = (req.permissions || []).includes("attendance.org.read")
    ? "hr"
    : "manager";

  const result = await listAllService(
    req.query,
    scope,
    req.employee?._id
  );

  return res.status(result.statusCode).json(result.data);
});