// TDS per employee and month: list (with the labelled estimate), set,
// import, copy the estimate. Changing TDS after the run was calculated
// recalculates that payslip; after approval it's refused (add an
// adjustment in the next run instead). Nobody sets their own TDS.
import Employee from "../../employees/models/Employee.js";
import PayrollRun from "../models/PayrollRun.js";
import PayrollTds from "../models/PayrollTds.js";
import { objectId } from "../../../shared/validation/inputs.js";
import { employeeName } from "../../employees/services/audienceEmployees.js";
import { toPaise } from "./money.js";
import { componentsFor } from "./componentService.js";
import { rulesForMonth } from "./statutoryService.js";
import { monthEnd } from "./statutoryRules.js";
import { assignmentOn } from "./assignmentService.js";
import { employeesForMonth, refreshEntry, runInputs } from "./runService.js";
import { estimateFor, parseTdsImport } from "./tdsRules.js";

const fail = (statusCode, message, fields) => Object.assign(new Error(message), { statusCode, ...(fields ? { fields } : {}) });

const parseScope = (query) => {
  objectId(query.companyId, { label: "Company", required: true });
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(String(query.month || ""))) throw fail(400, "Month must be YYYY-MM.", { month: "Choose a month." });
  return { company: query.companyId, month: query.month };
};

// TDS can change only while the month's run (if any) isn't approved.
const assertOpen = async (company, month) => {
  const run = await PayrollRun.findOne({ company, month }).select("status").lean();
  if (run && ["approved", "locked"].includes(run.status)) {
    throw fail(409, `Payroll for ${month} is ${run.status}: TDS can't change. Add an adjustment line in the next run instead.`);
  }
  return run;
};

runInputs.tds = async (company, month) => new Map((await PayrollTds.find({ company, month }).select("employee amount").lean()).map((t) => [String(t.employee), t.amount]));

export const listTds = async (query = {}) => {
  const { company, month } = parseScope(query);
  const employees = await employeesForMonth(company, month);
  const entries = new Map((await PayrollTds.find({ company, month }).populate("history.by", "name").lean()).map((t) => [String(t.employee), t]));
  const [components, rules] = [await componentsFor(company), await rulesForMonth(month)];
  const byCode = new Map(components.map((c) => [c.code, c]));
  const end = monthEnd(month);
  const rows = [];
  for (const employee of employees) {
    const assignment = await assignmentOn(employee._id, end);
    const tds = entries.get(String(employee._id));
    rows.push({
      employee: { _id: employee._id, employeeId: employee.employeeId, name: employeeName(employee) },
      hasSalary: Boolean(assignment),
      tds: tds ? { amount: tds.amount, source: tds.source, note: tds.note, updatedAt: tds.updatedAt, history: tds.history } : null,
      estimate: assignment ? estimateFor(assignment, byCode, rules.TDS?.params) : null,
    });
  }
  const run = await PayrollRun.findOne({ company, month }).select("status").lean();
  return { month, runStatus: run?.status || null, rows };
};

const save = async ({ company, month, employee, amount, source, note, user, action }) => {
  const existing = await PayrollTds.findOne({ employee: employee._id, month }).select("_id").lean();
  await PayrollTds.updateOne(
    { employee: employee._id, month },
    {
      $set: { company, amount, source, note },
      $push: { history: { action: existing ? (action === "set" ? "changed" : action) : action, at: new Date(), by: user._id } },
    },
    { upsert: true, runValidators: true }
  );
};

const employeeOf = async (company, employeeId, user) => {
  objectId(employeeId, { label: "Employee", required: true });
  const employee = await Employee.findById(employeeId).select("company user employeeId").lean();
  if (!employee || String(employee.company) !== String(company)) throw fail(404, "Employee not found in this company.");
  if (String(employee.user) === String(user._id)) throw fail(403, "You can't set your own TDS; someone else with payroll.manage must.");
  return employee;
};

// PUT /payroll/tds/:employeeId { companyId, month, amount, note }
export const setTds = async (employeeId, body, user) => {
  const { company, month } = parseScope(body);
  const employee = await employeeOf(company, employeeId, user);
  const run = await assertOpen(company, month);
  let amount;
  try {
    amount = toPaise(body.amount, { label: "TDS" });
  } catch (error) {
    throw fail(400, "Please correct the TDS.", { amount: error.message });
  }
  const note = String(body.note ?? "").trim().slice(0, 300);
  await save({ company, month, employee, amount, source: "manual", note, user, action: "set" });
  if (run) await refreshEntry(run._id, employee._id, { tds: amount }, user, "TDS changed");
  return { employee: employee._id, month, amount, source: "manual" };
};

// POST /payroll/tds/:employeeId/use-estimate { companyId, month }
export const useEstimate = async (employeeId, body, user) => {
  const { company, month } = parseScope(body);
  const employee = await employeeOf(company, employeeId, user);
  const run = await assertOpen(company, month);
  const assignment = await assignmentOn(employee._id, monthEnd(month));
  const [components, rules] = [await componentsFor(company), await rulesForMonth(month)];
  const estimate = estimateFor(assignment, new Map(components.map((c) => [c.code, c])), rules.TDS?.params);
  if (!estimate) throw fail(409, "No estimate: the employee has no salary this month, or there is no TDS rule.");
  await save({ company, month, employee, amount: estimate.monthly, source: "estimate", note: "Copied from the estimate.", user, action: "from_estimate" });
  if (run) await refreshEntry(run._id, employee._id, { tds: estimate.monthly }, user, "TDS copied from the estimate");
  return { employee: employee._id, month, amount: estimate.monthly, source: "estimate", label: estimate.label };
};

// POST /payroll/tds/import { companyId, month, csv }: all lines or none.
export const importTds = async (body, user) => {
  const { company, month } = parseScope(body);
  const run = await assertOpen(company, month);
  const employees = await employeesForMonth(company, month);
  const known = new Map(employees.filter((e) => e.employeeId).map((e) => [String(e.employeeId), e]));
  const lines = parseTdsImport(body.csv, known);
  const own = lines.find((line) => String(line.employee.user?._id || line.employee.user) === String(user._id));
  if (own) throw fail(403, `The file includes your own TDS (${own.employeeId}); someone else with payroll.manage must enter it.`);
  for (const line of lines) {
    await save({ company, month, employee: line.employee, amount: line.amount, source: "import", note: line.note, user, action: "imported" });
    if (run) await refreshEntry(run._id, line.employee._id, { tds: line.amount }, user, "TDS imported");
  }
  return { imported: lines.length, month };
};
