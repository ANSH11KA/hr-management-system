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
import { buildLeaveReport, leaveReportCsv } from "../services/leaveReport.js";
import { sendCsv } from "../../../shared/utils/csv.js";
import { getApprovalChainSettings, saveApprovalChain } from "../services/approvalChainService.js";

// Leave types (GET: everyone signed in; PUT: HR)
export const types = wrap(async (req, res) => res.json(await listLeaveTypes()));
export const updateType = wrap(async (req, res) => res.json(await updateLeaveType(req.params.code, req.body, req.user)));

// Balances
export const myBalances = wrap(async (req, res) => res.json(await getMyBalances(req.employee, req.query)));
// req.permissions: set by the route (leave.org.read / leave.team.read).
export const balances = wrap(async (req, res) => res.json(await listBalances(req.permissions, req.employee, req.query)));
export const ledger = wrap(async (req, res) => res.json(await getEmployeeLedger(req.permissions, req.employee, req.params.employeeId, req.query)));
export const adjust = wrap(async (req, res) => res.status(201).json(await adjustBalance(req.params.employeeId, req.body, req.user)));

// Leave taken in a range (scope as for balances); ?format=csv downloads it.
export const report = wrap(async (req, res) => {
  const result = await buildLeaveReport(req.query, { permissions: req.permissions, employee: req.employee });
  if (req.query.format === "csv") return sendCsv(res, `leave-${result.from}-to-${result.to}.csv`, leaveReportCsv(result));
  res.json(result);
});

// Policy administration (HR)
export const settings = wrap(async (req, res) => res.json(await getPolicySetting()));

// Leave approval chain (leave.policy.manage).
export const approvalChain = wrap(async (req, res) => res.json(await getApprovalChainSettings()));
export const saveChain = wrap(async (req, res) => res.json(await saveApprovalChain(req.body, req.user)));
export const backfillPreview = wrap(async (req, res) => res.json(await previewBackfill(req.body)));
export const backfillApply = wrap(async (req, res) => res.json(await applyBackfill(req.body, req.user)));
export const reevaluationPreview = wrap(async (req, res) => res.json(await previewReevaluation()));
export const reevaluationApply = wrap(async (req, res) => res.json(await applyReevaluation(req.body, req.user)));
export const lop = wrap(async (req, res) => res.json(await lopFeed(req.query)));
export const audit = wrap(async (req, res) => res.json(await listLeaveAudit(req.query)));
