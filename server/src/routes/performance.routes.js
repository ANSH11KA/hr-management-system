// Performance: earlier ratings and review cycles.
// Mounted from routes/index.js (order matters there).
import { Router } from "express";

import { protect, requireEmployeeProfile } from "../middleware/auth.js";
import { requireAnyPermission, requirePermission } from "../middleware/permission.js";
import * as performance from "../modules/performance/controllers/performance.js";
import * as perfCycle from "../modules/performance/controllers/performanceCycle.js";

const r = Router();

// =====================================
// PERFORMANCE MANAGEMENT
// =====================================

// Legacy single ratings (daily by the manager, monthly by HR) stay
// readable. Daily entry is retired (410); HR's monthly rating remains.
const perfOwn = requirePermission("performance.own.read");
const perfTeamRead = requirePermission("performance.team.read");
const perfTeamSubmit = requirePermission("performance.team.submit");
const perfHr = requirePermission("performance.hr.manage");
r.get("/performance/manager/team", protect, perfTeamSubmit, requireEmployeeProfile, performance.getManagerTeam);
r.post("/performance/manager/daily", protect, perfTeamSubmit, performance.dailyReviewRetired);
r.get("/performance/manager/team-reviews", protect, perfTeamRead, requireEmployeeProfile, performance.getManagerTeamReviews);
r.get("/performance/hr/employees", protect, perfHr, performance.getHREmployees);
r.post("/performance/hr/monthly", protect, perfHr, performance.submitHRMonthlyReview);
r.get("/performance/hr/monthly", protect, perfHr, performance.getHRMonthlyReviews);
r.get("/performance/hr/daily", protect, perfHr, performance.getHRDailyReviews);
r.get("/performance/me", protect, perfOwn, requireEmployeeProfile, performance.getMyPerformance);

// Review cycle (performance/services/performanceRules.js): scope own /
// team (performance.team.read) / organisation (performance.hr.manage).
// A finaliser (performance.review.finalise) sees only reviews waiting for HR.
const perfRead = requireAnyPermission("performance.own.read", "performance.team.read", "performance.hr.manage", "performance.review.finalise");
const perfOpen = requireAnyPermission("performance.team.submit", "performance.hr.manage");
r.get("/performance/report", protect, requireAnyPermission("performance.team.read", "performance.hr.manage"), perfCycle.performanceReport);
r.get("/performance/reviews", protect, perfRead, perfCycle.listReviews);
r.post("/performance/reviews", protect, perfOpen, perfCycle.openReview);
r.post("/performance/reviews/bulk", protect, perfOpen, perfCycle.openReviewsInBulk);
r.get("/performance/reviews/:id", protect, perfRead, perfCycle.getReview);
r.patch("/performance/reviews/:id/self", protect, requirePermission("performance.self.submit"), requireEmployeeProfile, perfCycle.saveSelfAssessment);
r.patch("/performance/reviews/:id/evaluation", protect, perfOpen, perfCycle.saveEvaluation);
r.patch("/performance/reviews/:id/hr", protect, requireAnyPermission("performance.hr.manage", "performance.review.finalise"), perfCycle.hrReview);
r.patch("/performance/reviews/:id/cancel", protect, perfOpen, perfCycle.cancelReview);
r.patch("/performance/reviews/:id/plan", protect, perfOpen, perfCycle.updatePlan);

export default r;
