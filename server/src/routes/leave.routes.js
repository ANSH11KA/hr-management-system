// Leave requests, types, balances, policy, approval chain, reports.
// Mounted from routes/index.js (order matters there).
import { Router } from "express";

import { protect, requireEmployeeProfile } from "../middleware/auth.js";
import { requireAnyPermission, requirePermission } from "../middleware/permission.js";
import * as lv from "../modules/leave/controllers/leave.js";
import * as leavePolicy from "../modules/leave/controllers/leavePolicy.js";
import { requireManagerProfile } from "./shared.js";

const r = Router();

// =====================================
// LEAVE MANAGEMENT (permissions; default roles keep the access the role
// checks gave: managers and employees apply, managers and HR review)
// =====================================

const applyLeave = requirePermission("leave.apply");
// Scope: leave.org.read = everyone, otherwise direct and indirect reports
// (requireAnyPermission sets req.permissions for the handlers).
const readLeaves = requireAnyPermission("leave.org.read", "leave.team.read");
const reviewLeave = requireAnyPermission("leave.review");
const manageLeavePolicy = requirePermission("leave.policy.manage");

// Apply for leave. A manager's leave is reviewed by their own manager, or
// HR if they have none (leaveService.assertCanReviewLeave).
r.post("/leaves", protect, applyLeave, requireEmployeeProfile, lv.applyLeave);

// What a request would cost (paid days and LOP) before applying
r.get("/leaves/preview", protect, applyLeave, requireEmployeeProfile, lv.previewLeave);

// Own leave history
r.get("/leaves/me", protect, requirePermission("leave.own.read"), requireEmployeeProfile, lv.myLeaves);

// Cancel own leave: pending, or approved before it starts
r.patch("/leaves/:id/cancel", protect, requirePermission("leave.cancel"), requireEmployeeProfile, lv.cancelLeave);

// List leave requests (scope as above)
r.get("/leaves", protect, readLeaves, requireManagerProfile, lv.listLeaves);

// Approve / reject (leave.review; anyone's with leave.org.read, otherwise
// reports only)
r.patch("/leaves/:id/approve", protect, reviewLeave, requireManagerProfile, (req, res, next) => {
  req.body.status = "Approved";
  return lv.decide(req, res, next);
});
r.patch("/leaves/:id/reject", protect, reviewLeave, requireManagerProfile, (req, res, next) => {
  req.body.status = "Rejected";
  return lv.decide(req, res, next);
});

// Override an already approved or rejected leave decision
r.patch("/leaves/:id/override", protect, requirePermission("leave.override"), lv.overrideLeave);

// =====================================
// LEAVE TYPES, BALANCES AND POLICY (docs/LEAVE_POLICY.md)
// =====================================

// Leave types: everyone signed in reads; leave.policy.manage configures
r.get("/leave-types", protect, leavePolicy.types);
r.put("/leave-types/:code", protect, manageLeavePolicy, leavePolicy.updateType);

// Own balances and ledger
r.get("/leave-balances/me", protect, requirePermission("leave.own.read"), requireEmployeeProfile, leavePolicy.myBalances);

// Balances (scope as for leave requests)
r.get("/leave-balances", protect, readLeaves, requireManagerProfile, leavePolicy.balances);
r.get("/leave-balances/:employeeId/ledger", protect, readLeaves, requireManagerProfile, leavePolicy.ledger);

// Adjust a balance with a reason (audited)
r.post("/leave-balances/:employeeId/adjust", protect, requirePermission("leave.balance.adjust"), leavePolicy.adjust);

// Policy start date and backfill, re-evaluation, LOP feed, audit
r.get("/leave-policy/settings", protect, manageLeavePolicy, leavePolicy.settings);
// Approval chain: levels a new leave request passes through (empty = the
// manager, or HR when there is none)
r.get("/leave-policy/approval-chain", protect, manageLeavePolicy, leavePolicy.approvalChain);
r.put("/leave-policy/approval-chain", protect, manageLeavePolicy, leavePolicy.saveChain);
r.post("/leave-policy/backfill/preview", protect, manageLeavePolicy, leavePolicy.backfillPreview);
r.post("/leave-policy/backfill/apply", protect, manageLeavePolicy, leavePolicy.backfillApply);
r.get("/leave-policy/reevaluation", protect, manageLeavePolicy, leavePolicy.reevaluationPreview);
r.post("/leave-policy/reevaluation/apply", protect, manageLeavePolicy, leavePolicy.reevaluationApply);
r.get("/leave-policy/lop", protect, manageLeavePolicy, leavePolicy.lop);
r.get("/leave-policy/audit", protect, manageLeavePolicy, leavePolicy.audit);

// Leave taken in a range, by employee, type and department (same scope as
// balances); ?format=csv downloads it
r.get("/leave-reports/summary", protect, readLeaves, requireManagerProfile, leavePolicy.report);

export default r;
