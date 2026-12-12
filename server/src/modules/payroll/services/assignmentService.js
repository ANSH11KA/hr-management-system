// Salary assignments: the single source of an employee's CTC.
//
// - Assign or revise: a revision closes the record in force the day
//   before the new one starts; records never overlap.
// - Employee.annualCtc follows the record in force today.
// - Nobody assigns or revises their own salary.
// - Never in a locked payroll month: pay a difference as an adjustment
//   line in the next run instead.
// - The history says what happened, who and when; never an amount, and
//   nothing here logs an amount.
import mongoose from "mongoose";
import Employee from "../../employees/models/Employee.js";
import Location from "../../organization/models/Location.js";
import SalaryAssignment from "../models/SalaryAssignment.js";
import SalaryTemplate from "../models/SalaryTemplate.js";
import SalaryProposal from "../models/SalaryProposal.js";
import { objectId } from "../../../shared/validation/inputs.js";
import { isValidDateStr, todayStr } from "../../../shared/utils/time.js";
import { toPaise } from "./money.js";
import { componentsFor } from "./componentService.js";
import { settingsForCompany } from "./payrollSettingsService.js";
import { SIMPLE_MODE_NOTE, runSettingsOf } from "./payrollSettingsRules.js";
import { rulesForMonth } from "./statutoryService.js";
import { stateKey } from "./statutoryRules.js";
import { computeBreakdown, statutoryFlagsOf, locationStateOf } from "./structureRules.js";
import { payrollLock } from "./payrollLock.js";
import { ASSIGNMENT_REASONS } from "../models/SalaryAssignment.js";

const fail = (statusCode, message, fields) => Object.assign(new Error(message), { statusCode, ...(fields ? { fields } : {}) });

export const addDay = (date, days) => {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

const EMPLOYEE_FIELDS = "employeeId user company locationId joiningDate employmentStatus employment.lastWorkingDate personal.firstName personal.lastName personal.gender statutory designation department";

export const employeeForSalary = async (id, session = null) => {
  objectId(id, { label: "Employee", required: true });
  const employee = await Employee.findById(id).select(EMPLOYEE_FIELDS).populate("user", "name").session(session).lean();
  if (!employee) throw fail(404, "Employee not found.");
  const location = employee.locationId ? await Location.findById(employee.locationId).select("name address.state").session(session).lean() : null;
  return { ...employee, workState: locationStateOf(location) };
};

const dateKey = (value) => (value instanceof Date ? value.toISOString().slice(0, 10) : String(value || "").slice(0, 10));

// The CTC split for an employee, template and date (no writes). Simple
// payroll: no statutory rules, so the monthly gross is CTC / 12 and the
// estimate has no PF, ESI or PT.
export const breakdownFor = async ({ employee, template, annualCtc, effectiveFrom }) => {
  const month = effectiveFrom.slice(0, 7);
  const [components, settings] = [await componentsFor(template.company), runSettingsOf(await settingsForCompany(template.company))];
  if (settings.mode === "simple") {
    const breakdown = computeBreakdown({ annualCtc, lines: template.lines, components: new Map(components.map((c) => [c.code, c])), rules: {}, employee: {}, rounding: settings.rounding, month });
    breakdown.notes = [`Simple payroll: ${SIMPLE_MODE_NOTE}. Estimated before loss of pay and one-off lines.`];
    return { breakdown, basis: { pfApplicable: false, esiApplicable: false, state: employee.workState, rules: [], mode: "simple" } };
  }
  const rules = await rulesForMonth(month);
  const pt = employee.workState ? rules.PT.get(stateKey(employee.workState)) : null;
  const breakdown = computeBreakdown({
    annualCtc,
    lines: template.lines,
    components: new Map(components.map((c) => [c.code, c])),
    rules: { PF: rules.PF?.params, ESI: rules.ESI?.params, PT: pt?.params || null },
    employee: { ...statutoryFlagsOf(employee), gender: employee.personal?.gender },
    rounding: settings.rounding,
    month,
  });
  const used = [rules.PF, rules.ESI, pt].filter(Boolean).map((r) => ({ rule: r._id, kind: r.kind, version: r.version }));
  return { breakdown, basis: { ...statutoryFlagsOf(employee), state: employee.workState, rules: used } };
};

const parseInput = (body = {}) => {
  const errors = {};
  let annualCtc;
  try {
    annualCtc = toPaise(body.annualCtc, { label: "Annual CTC" });
    if (annualCtc <= 0) errors.annualCtc = "Annual CTC must be more than zero.";
  } catch (error) {
    errors.annualCtc = error.message;
  }
  if (!isValidDateStr(body.effectiveFrom)) errors.effectiveFrom = "Effective from must be a date (YYYY-MM-DD).";
  if (!mongoose.isValidObjectId(body.templateId)) errors.templateId = "Choose a salary structure.";
  if (body.reason !== undefined && !ASSIGNMENT_REASONS.includes(body.reason)) errors.reason = `Reason must be one of: ${ASSIGNMENT_REASONS.join(", ")}.`;
  const note = String(body.note ?? "").trim();
  if (note.length > 500) errors.note = "Note must not exceed 500 characters.";
  if (Object.keys(errors).length) throw fail(400, "Please correct the salary.", errors);
  return { annualCtc, effectiveFrom: body.effectiveFrom, templateId: body.templateId, reason: body.reason, note };
};

const templateFor = async (templateId, companyId, session = null) => {
  const template = await SalaryTemplate.findById(templateId).select("-history").session(session).lean();
  if (!template || String(template.company) !== String(companyId)) throw fail(400, "Choose one of the company's salary structures.", { templateId: "Not a structure of this employee's company." });
  if (!template.active) throw fail(400, "That salary structure is archived.", { templateId: "Archived." });
  return template;
};

// Keeps Employee.annualCtc (rupees) in step with the record in force today.
export const syncAnnualCtc = async (employeeId, session = null) => {
  const today = todayStr();
  const current = await SalaryAssignment.findOne({ employee: employeeId, effectiveFrom: { $lte: today } }).sort({ effectiveFrom: -1 }).select("annualCtc").session(session).lean();
  await Employee.updateOne({ _id: employeeId }, { $set: { annualCtc: current ? current.annualCtc / 100 : null } }, { session });
};

// POST /payroll/assignments/preview
export const previewAssignment = async (body) => {
  const input = parseInput(body);
  objectId(body.employeeId, { label: "Employee", required: true });
  const employee = await employeeForSalary(body.employeeId);
  const template = await templateFor(input.templateId, employee.company);
  const { breakdown } = await breakdownFor({ employee, template, annualCtc: input.annualCtc, effectiveFrom: input.effectiveFrom });
  return { breakdown, templateName: template.name };
};

// POST /payroll/assignments { employeeId, templateId, annualCtc (rupees), effectiveFrom, reason, note }
export const assignSalary = async (body, user, { proposalId = null } = {}) => {
  const input = parseInput(body);
  objectId(body.employeeId, { label: "Employee", required: true });
  const session = await mongoose.startSession();
  let created;
  try {
    await session.withTransaction(async () => {
      const employee = await employeeForSalary(body.employeeId, session);
      if (String(employee.user?._id || employee.user) === String(user._id)) throw fail(403, "You can't set your own salary; someone else with salary.manage must.");
      if (!employee.company) throw fail(400, "The employee has no company; set it before assigning a salary.");
      if (input.effectiveFrom < dateKey(employee.joiningDate)) throw fail(400, "The salary can't start before the joining date.", { effectiveFrom: `On or after ${dateKey(employee.joiningDate)}.` });
      if (await payrollLock.isMonthLocked(employee.company, input.effectiveFrom.slice(0, 7))) {
        throw fail(409, `Payroll for ${input.effectiveFrom.slice(0, 7)} is locked. Start the salary in a later month and pay the difference as an adjustment line in the next run.`, {
          effectiveFrom: "In a locked payroll month.",
        });
      }
      const template = await templateFor(input.templateId, employee.company, session);
      const current = await SalaryAssignment.findOne({ employee: employee._id, status: "active" }).session(session).lean();
      const reason = input.reason || (current ? "revision" : "joining");
      if (current && ["joining", "initial"].includes(reason)) throw fail(400, "The employee already has a salary: this is a revision, promotion or correction.", { reason: "Choose revision, promotion or correction." });
      if (!current && !["joining", "initial"].includes(reason)) throw fail(400, "The employee has no salary yet: the first one is joining or initial.", { reason: "Choose joining or initial." });
      if (current && input.effectiveFrom <= current.effectiveFrom) {
        throw fail(409, `The current salary starts on ${current.effectiveFrom}; a revision must start after it.`, { effectiveFrom: `After ${current.effectiveFrom}.` });
      }
      const { breakdown, basis } = await breakdownFor({ employee, template, annualCtc: input.annualCtc, effectiveFrom: input.effectiveFrom });
      const at = new Date();
      if (current) {
        const closed = await SalaryAssignment.updateOne(
          { _id: current._id, status: "active" },
          { $set: { status: "closed", effectiveTo: addDay(input.effectiveFrom, -1) }, $push: { history: { action: "closed", at, by: user._id, note: `Replaced from ${input.effectiveFrom} (${reason}).` } } },
          { session }
        );
        if (closed.modifiedCount !== 1) throw fail(409, "The salary changed at the same time. Reload and try again.");
      }
      [created] = await SalaryAssignment.create(
        [
          {
            employee: employee._id,
            company: employee.company,
            template: template._id,
            templateName: template.name,
            lines: template.lines,
            annualCtc: breakdown.annualCtc,
            monthlyCtc: breakdown.monthlyCtc,
            gross: breakdown.gross,
            earnings: breakdown.earnings,
            employer: breakdown.employer,
            ctcRounding: breakdown.ctcRounding,
            deductions: breakdown.deductions,
            estimatedNet: breakdown.estimatedNet,
            basis,
            effectiveFrom: input.effectiveFrom,
            status: "active",
            reason,
            note: input.note,
            revisionOf: current?._id || null,
            createdBy: user._id,
            history: [{ action: "assigned", at, by: user._id, note: proposalId ? "Confirmed from a proposal." : "" }],
          },
        ],
        { session }
      );
      await syncAnnualCtc(employee._id, session);
    });
  } catch (error) {
    if (error?.code === 11000) throw fail(409, "The salary changed at the same time. Reload and try again.");
    throw error;
  } finally {
    await session.endSession();
  }
  return created.toObject();
};

// The employee's records, newest first, and the one in force today.
export const salaryHistory = async (employeeId) => {
  objectId(employeeId, { label: "Employee", required: true });
  const assignments = await SalaryAssignment.find({ employee: employeeId }).populate("createdBy history.by", "name").sort({ effectiveFrom: -1 }).lean();
  const today = todayStr();
  const current = assignments.find((a) => a.effectiveFrom <= today && (!a.effectiveTo || a.effectiveTo >= today)) || null;
  const upcoming = assignments.filter((a) => a.effectiveFrom > today);
  return { current, upcoming, assignments };
};

// The record in force on a date (payroll: the month's last paid day).
export const assignmentOn = async (employeeId, date, session = null) =>
  SalaryAssignment.findOne({ employee: employeeId, effectiveFrom: { $lte: date }, $or: [{ effectiveTo: null }, { effectiveTo: { $gte: date } }] })
    .sort({ effectiveFrom: -1 })
    .session(session)
    .lean();

// Active (or probation) employees with no company: they are on no
// company's salary list or pay run. Counts only. company: null also
// matches a missing field.
export const ACTIVE_STATUSES = Object.freeze(["active", "probation"]);
export const activeWithoutCompanyFilter = () => ({ company: null, employmentStatus: { $in: [...ACTIVE_STATUSES] } });
export const countActiveWithoutCompany = () => Employee.countDocuments(activeWithoutCompanyFilter());

// GET /payroll/assignments?companyId= : each active employee with their
// current salary or none, and how many active employees have no company
// (withoutCompany; the page says why it is empty). Salary pages only
// (salary.read).
export const salaryRoster = async (companyId) => {
  objectId(companyId, { label: "Company", required: true });
  const employees = await Employee.find({ company: companyId, employmentStatus: { $in: [...ACTIVE_STATUSES] } })
    .select("employeeId personal.firstName personal.lastName user designation department joiningDate")
    .populate("user", "name")
    .sort({ employeeId: 1 })
    .lean();
  const today = todayStr();
  const assignments = await SalaryAssignment.find({ employee: { $in: employees.map((e) => e._id) } }).select("employee annualCtc gross estimatedNet monthlyCtc effectiveFrom effectiveTo templateName reason").sort({ effectiveFrom: -1 }).lean();
  const proposals = await SalaryProposal.find({ employee: { $in: employees.map((e) => e._id) }, status: "pending" }).select("employee").lean();
  const pending = new Set(proposals.map((p) => String(p.employee)));
  const { mode } = await settingsForCompany(companyId);
  const withoutCompany = await countActiveWithoutCompany();
  return {
    // The company's payroll mode: simple mode enters a monthly salary.
    mode,
    withoutCompany,
    rows: employees.map((employee) => {
      const own = assignments.filter((a) => String(a.employee) === String(employee._id));
      const current = own.find((a) => a.effectiveFrom <= today && (!a.effectiveTo || a.effectiveTo >= today)) || null;
      return {
        employee: { _id: employee._id, employeeId: employee.employeeId, name: [employee.personal?.firstName, employee.personal?.lastName].filter(Boolean).join(" ") || employee.user?.name || "", designation: employee.designation, department: employee.department },
        current,
        upcoming: own.find((a) => a.effectiveFrom > today) || null,
        proposalPending: pending.has(String(employee._id)),
      };
    }),
  };
};

// ---------------------------------------------------------------- proposals

export const listProposals = async (companyId) => {
  objectId(companyId, { label: "Company", required: true });
  const proposals = await SalaryProposal.find({ company: companyId, status: "pending" })
    .populate({ path: "employee", select: "employeeId personal.firstName personal.lastName user", populate: { path: "user", select: "name" } })
    .populate("template", "name")
    .sort({ createdAt: 1 })
    .lean();
  return { proposals };
};

// HR confirms (optionally changing the CTC, structure or date): the
// assignment is created then, by them.
export const confirmProposal = async (id, body, user) => {
  objectId(id, { label: "Proposal", required: true });
  const proposal = await SalaryProposal.findById(id).lean();
  if (!proposal) throw fail(404, "Proposal not found.");
  if (proposal.status !== "pending") throw fail(409, "This proposal was already decided.");
  const assignment = await assignSalary(
    {
      employeeId: String(proposal.employee),
      templateId: body.templateId ?? (proposal.template ? String(proposal.template) : undefined),
      annualCtc: body.annualCtc ?? proposal.annualCtc / 100,
      effectiveFrom: body.effectiveFrom ?? proposal.effectiveFrom,
      reason: "initial",
      note: String(body.note ?? `Proposed from ${proposal.source.replace(/_/g, " ")}.`),
    },
    user,
    { proposalId: proposal._id }
  );
  await SalaryProposal.updateOne({ _id: proposal._id, status: "pending" }, { $set: { status: "confirmed", decidedBy: user._id, decidedAt: new Date(), assignment: assignment._id } });
  return assignment;
};

export const rejectProposal = async (id, body, user) => {
  objectId(id, { label: "Proposal", required: true });
  const out = await SalaryProposal.findOneAndUpdate(
    { _id: id, status: "pending" },
    { $set: { status: "rejected", decidedBy: user._id, decidedAt: new Date(), note: String(body.note ?? "").trim().slice(0, 500) } },
    { returnDocument: "after" }
  ).lean();
  if (!out) throw fail(409, "This proposal was already decided or doesn't exist.");
  return out;
};
