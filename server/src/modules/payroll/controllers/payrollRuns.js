// Payroll runs (services/runService.js). Viewing: payroll.manage or
// payroll.approve. Preparing (create, calculate, one-off lines, submit):
// payroll.manage. Approving: payroll.approve, by someone who didn't prepare
// it. Returning and locking: either.
import { wrap } from "../../../shared/utils/wrap.js";
import * as runs from "../services/runService.js";
// Installs the carry-over input and the after-lock step on the run.
import { listCarryOvers } from "../services/carryOverService.js";

export const list = wrap(async (req, res) => res.json(await runs.listRuns(req.query)));
export const get = wrap(async (req, res) => res.json(await runs.getRun(req.params.id)));
export const entry = wrap(async (req, res) => res.json({ entry: await runs.getEntry(req.params.id, req.params.entryId) }));

export const create = wrap(async (req, res) => {
  const run = await runs.createRun(req.body, req.user);
  res.status(201).json({ message: "Payroll run created. Calculate it next.", run });
});

export const calculate = wrap(async (req, res) => {
  const run = await runs.calculateRun(req.params.id, req.user);
  res.json({ message: `Calculated: ${run.totals.employees} employee(s).`, run });
});

export const addOneOff = wrap(async (req, res) => {
  const entry = await runs.addOneOff(req.params.id, req.params.entryId, req.body, req.user);
  res.status(201).json({ message: "Line added and the payslip recalculated.", entry });
});

export const removeOneOff = wrap(async (req, res) => {
  const entry = await runs.removeOneOff(req.params.id, req.params.entryId, req.params.lineId, req.user);
  res.json({ message: "Line removed and the payslip recalculated.", entry });
});

export const submit = wrap(async (req, res) => res.json({ message: "Submitted for review.", run: await runs.submitRun(req.params.id, req.user) }));
export const returnRun = wrap(async (req, res) => res.json({ message: "Returned to the preparer.", run: await runs.returnRun(req.params.id, req.body, req.user) }));

export const approve = wrap(async (req, res) => {
  const { run, unverified } = await runs.approveRun(req.params.id, req.user);
  res.json({
    message: unverified.length ? `Approved. Warning: approved with statutory rules not verified (${unverified.join(", ")}); allowed on this development database only.` : "Approved.",
    run,
    unverified,
  });
});

export const lock = wrap(async (req, res) => res.json({ message: "Locked. Payslips are available to employees.", run: await runs.lockRun(req.params.id, req.user) }));

// GET /payroll/carry-overs?companyId= : changes in locked months waiting for
// the next run, with what it would pay, and the last ones paid.
export const carryOvers = wrap(async (req, res) => res.json(await listCarryOvers(req.query)));
