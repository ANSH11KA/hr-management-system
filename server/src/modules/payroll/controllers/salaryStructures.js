// Salary structure templates and employee salary assignments.
// Templates: view with the payroll setup permissions, change with
// salary.manage. Salaries: salary.read to view, salary.manage to change.
import { wrap } from "../../../shared/utils/wrap.js";
import * as structures from "../services/structureService.js";
import * as assignments from "../services/assignmentService.js";

// Templates
export const listTemplates = wrap(async (req, res) => res.json(await structures.listTemplates(req.params.companyId)));
export const getTemplate = wrap(async (req, res) => res.json({ template: await structures.getTemplate(req.params.id) }));
export const createTemplate = wrap(async (req, res) => {
  const template = await structures.createTemplate(req.params.companyId, req.body, req.user);
  res.status(201).json({ message: "Salary structure added.", template });
});
export const updateTemplate = wrap(async (req, res) => {
  const template = await structures.updateTemplate(req.params.id, req.body, req.user);
  res.json({ message: "Salary structure saved. Existing salaries keep their own copy.", template });
});
export const templateAction = wrap(async (req, res) => {
  const template = await structures.setTemplateState(req.params.id, req.body?.action, req.user);
  res.json({ message: "Salary structure updated.", template });
});

// Assignments
export const roster = wrap(async (req, res) => res.json(await assignments.salaryRoster(req.query.companyId)));
export const history = wrap(async (req, res) => res.json(await assignments.salaryHistory(req.params.employeeId)));
export const preview = wrap(async (req, res) => res.json(await assignments.previewAssignment(req.body)));
export const assign = wrap(async (req, res) => {
  const assignment = await assignments.assignSalary(req.body, req.user);
  res.status(201).json({ message: assignment.revisionOf ? "Salary revised. The previous record is closed." : "Salary assigned.", assignment });
});

// Proposals (scripts/proposeSalaryAssignments.js)
export const proposals = wrap(async (req, res) => res.json(await assignments.listProposals(req.query.companyId)));
export const confirmProposal = wrap(async (req, res) => {
  const assignment = await assignments.confirmProposal(req.params.id, req.body, req.user);
  res.status(201).json({ message: "Proposal confirmed: salary assigned.", assignment });
});
export const rejectProposal = wrap(async (req, res) => {
  const proposal = await assignments.rejectProposal(req.params.id, req.body, req.user);
  res.json({ message: "Proposal rejected.", proposal });
});
