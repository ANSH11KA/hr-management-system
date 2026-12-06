import { wrap } from "../../../shared/utils/wrap.js";
import { listLeaveTypes, updateLeaveType } from "../services/leaveTypeService.js";
import {
  adjustBalance,
  applyBackfill,
  applyReevaluation,
  getEmployeeLedger,
  getMyBalances,
  getPolicySetting,
  listBalances,
  listLeaveAudit,
  lopFeed,
  previewBackfill,
  previewReevaluation,
} from "../services/leavePolicyService.js";

// Leave types (GET: everyone signed in; PUT: HR)
export const types = wrap(async (req, res) => res.json(await listLeaveTypes()));
export const updateType = wrap(async (req, res) => res.json(await updateLeaveType(req.params.code, req.body, req.user)));

// Balances
export const myBalances = wrap(async (req, res) => res.json(await getMyBalances(req.employee, req.query)));
// req.permissions: set by the route (leave.org.read / leave.team.read).
export const balances = wrap(async (req, res) => res.json(await listBalances(req.permissions, req.employee, req.query)));
export const ledger = wrap(async (req, res) => res.json(await getEmployeeLedger(req.permissions, req.employee, req.params.employeeId, req.query)));
export const adjust = wrap(async (req, res) => res.status(201).json(await adjustBalance(req.params.employeeId, req.body, req.user)));

// Policy administration (HR)
export const settings = wrap(async (req, res) => res.json(await getPolicySetting()));
export const backfillPreview = wrap(async (req, res) => res.json(await previewBackfill(req.body)));
export const backfillApply = wrap(async (req, res) => res.json(await applyBackfill(req.body, req.user)));
export const reevaluationPreview = wrap(async (req, res) => res.json(await previewReevaluation()));
export const reevaluationApply = wrap(async (req, res) => res.json(await applyReevaluation(req.body, req.user)));
export const lop = wrap(async (req, res) => res.json(await lopFeed(req.query)));
export const audit = wrap(async (req, res) => res.json(await listLeaveAudit(req.query)));
