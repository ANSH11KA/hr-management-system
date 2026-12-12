// Payroll runs: create (one per company and month), calculate, one-off
// lines, submit for review, return, approve, lock.
//
// Calculating takes, for each employee of the company employed in the
// month: the salary assignment in force on their last paid day, LOP and
// leave from the leave module's feed, the statutory rules in force on the
// month's last day (PT / LWF for the work location's state), one-off lines,
// TDS and carry-overs; and stores the inputs with each result. The run
// keeps a snapshot of the settings, rule versions and components used.
//
// Nothing here logs an amount.
import Company from "../../organization/models/Company.js";
import Employee from "../../employees/models/Employee.js";
import Location from "../../organization/models/Location.js";
import PayrollRun from "../models/PayrollRun.js";
import PayrollEntry from "../models/PayrollEntry.js";
import StatutoryRule from "../models/StatutoryRule.js";
import { objectId } from "../../../shared/validation/inputs.js";
import { todayStr } from "../../../shared/utils/time.js";
import { decrypt } from "../../employees/utils/employeeEncryption.js";
import { statutoryFlagsOf, locationStateOf } from "./structureRules.js";
import { employeeName } from "../../employees/services/audienceEmployees.js";
import { lopRowsFor } from "../../leave/services/leavePolicyService.js";
import { findUsersWithPermission } from "../../users/services/permissionService.js";
import { notify } from "../../notifications/services/notify.js";
import { componentsFor } from "./componentService.js";
import { settingsForCompany } from "./payrollSettingsService.js";
import { runSettingsOf } from "./payrollSettingsRules.js";
import { rulesForMonth, ruleUseCheck } from "./statutoryService.js";
import { monthEnd, stateKey } from "./statutoryRules.js";
import { calculatePayslip } from "./payrollEngine.js";
import { allowUnverifiedRules } from "./payrollEnv.js";
import { assignmentOn } from "./assignmentService.js";
import { payrollLock } from "./payrollLock.js";
import { approvalCheck, assertApprover, assertRunMonth, assertTransition, lopInputOf, normaliseOneOff, paymentDateFor, ruleLabel, ruleSnapshotOf, totalsOf } from "./runRules.js";
import { logger } from "../../../shared/utils/logger.js";

const fail = (statusCode, message, fields) => Object.assign(new Error(message), { statusCode, ...(fields ? { fields } : {}) });

// Plug the run into the rule-edit and month-lock checks.
ruleUseCheck.inApprovedRun = async (ruleId) => Boolean(await PayrollRun.exists({ status: { $in: ["approved", "locked"] }, "snapshot.rules.rule": ruleId }));
payrollLock.isMonthLocked = async (companyId, month) => Boolean(await PayrollRun.exists({ company: companyId, month, status: "locked" }));

// Inputs per employee: LOP from the leave module; TDS and carry-overs
// filled by their modules. Each returns Map(employeeId -> value).
export const runInputs = {
  lop: (employees, month) => lopRowsFor(employees, month),
  tds: async () => new Map(),
  carryOvers: async () => new Map(),
};

const CALC_TIMEOUT_MS = 10 * 60 * 1000;
const dateKey = (value) => (value instanceof Date ? value.toISOString().slice(0, 10) : value ? String(value).slice(0, 10) : null);

const runOr404 = async (id) => {
  objectId(id, { label: "Run", required: true });
  const run = await PayrollRun.findById(id).lean();
  if (!run) throw fail(404, "Payroll run not found.");
  return run;
};

const history = (action, from, to, user, note = "") => ({ action, from, to, at: new Date(), by: user?._id || null, note });

// ---------------------------------------------------------------- reading

export const listRuns = async (query = {}) => {
  const filter = {};
  if (query.companyId) {
    objectId(query.companyId, { label: "Company", required: true });
    filter.company = query.companyId;
  }
  const runs = await PayrollRun.find(filter).select("-snapshot -history -excluded").populate("company", "name").populate("createdBy approvedBy lockedBy", "name").sort({ month: -1 }).limit(120).lean();
  return { runs };
};

const entrySummary = (entry) => ({
  _id: entry._id,
  employee: entry.employee,
  employeeId: entry.employeeSnapshot?.employeeId || "",
  name: entry.employeeSnapshot?.name || "",
  department: entry.employeeSnapshot?.department || "",
  state: entry.employeeSnapshot?.state || "",
  days: entry.result?.days || null,
  gross: entry.result?.gross ?? 0,
  totalDeductions: entry.result?.totalDeductions ?? 0,
  net: entry.result?.net ?? 0,
  flags: entry.result?.flags || [],
  oneOffs: entry.oneOffs?.length || 0,
  // Absences and missing half days left out of loss of pay (deductAbsences off).
  notDeductedDays: entry.attendance?.notDeductedDays || 0,
});

export const getRun = async (id) => {
  objectId(id, { label: "Run", required: true });
  const run = await PayrollRun.findById(id).populate("company", "name").populate("createdBy calculatedBy submittedBy approvedBy lockedBy preparers history.by", "name").lean();
  if (!run) throw fail(404, "Payroll run not found.");
  const entries = await PayrollEntry.find({ run: run._id }).select("employee employeeSnapshot result oneOffs attendance.notDeductedDays").sort({ "employeeSnapshot.employeeId": 1 }).lean();
  const unverified = (run.snapshot?.rules || []).filter((r) => r.status !== "verified").map(ruleLabel);
  return {
    run,
    entries: entries.map(entrySummary),
    unverifiedRules: unverified,
    unverifiedAllowed: allowUnverifiedRules(),
  };
};

export const getEntry = async (runId, entryId) => {
  objectId(entryId, { label: "Entry", required: true });
  const entry = await PayrollEntry.findOne({ _id: entryId, run: runId }).populate("oneOffs.by", "name").lean();
  if (!entry) throw fail(404, "Payroll entry not found.");
  return entry;
};

// ---------------------------------------------------------------- create

export const createRun = async (body, user) => {
  objectId(body.companyId, { label: "Company", required: true });
  assertRunMonth(body.month, todayStr());
  const company = await Company.findById(body.companyId).select("name").lean();
  if (!company) throw fail(404, "Company not found.");
  const existing = await PayrollRun.findOne({ company: company._id, month: body.month }).select("status").lean();
  if (existing) throw fail(409, `A payroll run for ${company.name}, ${body.month} already exists (${existing.status.replace("_", " ")}). Open it instead.`);
  try {
    const run = await PayrollRun.create({
      company: company._id,
      month: body.month,
      status: "draft",
      createdBy: user._id,
      preparers: [user._id],
      history: [history("created", "", "draft", user)],
    });
    return run.toObject();
  } catch (error) {
    if (error?.code === 11000) throw fail(409, `A payroll run for ${company.name}, ${body.month} already exists.`);
    throw error;
  }
};

// ---------------------------------------------------------------- calculate

const EMPLOYEE_FIELDS =
  "employeeId user company locationId joiningDate employmentStatus employment.lastWorkingDate personal.firstName personal.lastName personal.gender statutory designation department bank.bankName bank.ifscCode +bank.accountNumber";

export const employeesForMonth = async (companyId, month) => {
  const start = `${month}-01`;
  const end = monthEnd(month);
  return Employee.find({
    company: companyId,
    joiningDate: { $lte: new Date(`${end}T23:59:59.999+05:30`) },
    $or: [{ employmentStatus: { $in: ["active", "probation"] } }, { "employment.lastWorkingDate": { $gte: start } }],
  })
    .select(EMPLOYEE_FIELDS)
    .populate("user", "name")
    .sort({ employeeId: 1 })
    .lean();
};

const last4 = (encrypted) => {
  try {
    const plain = encrypted ? decrypt(encrypted) : "";
    return plain ? String(plain).slice(-4) : "";
  } catch {
    return "";
  }
};

export const employeeSnapshotOf = (employee, location) => ({
  employeeId: employee.employeeId || "",
  name: employeeName(employee),
  designation: employee.designation || "",
  department: employee.department || "",
  location: location?.name || "",
  state: locationStateOf(location),
  gender: employee.personal?.gender || "",
  joiningDate: dateKey(employee.joiningDate),
  lastWorkingDate: dateKey(employee.employment?.lastWorkingDate),
  ...statutoryFlagsOf(employee),
  uan: employee.statutory?.uan || "",
  pfNumber: employee.statutory?.pfNumber || "",
  esicNumber: employee.statutory?.esicNumber || "",
  bank: { bankName: employee.bank?.bankName || "", ifsc: employee.bank?.ifscCode || "", accountLast4: last4(employee.bank?.accountNumber) },
});

// Rule parameters for one employee from the run snapshot.
const rulesFromSnapshot = (snapshot, state) => {
  const find = (kind, withState = false) => snapshot.rules.find((r) => r.kind === kind && (!withState || stateKey(r.state) === stateKey(state)))?.params || null;
  return { PF: find("PF"), ESI: find("ESI"), PT: state ? find("PT", true) : null, LWF: state ? find("LWF", true) : null };
};

const componentMap = (snapshot) => new Map((snapshot.components || []).map((c) => [c.code, c]));

// Runs the engine for one entry from its stored inputs and the run snapshot.
export const computeEntry = (run, entry) => {
  const snap = entry.employeeSnapshot;
  const result = calculatePayslip({
    month: run.month,
    settings: run.snapshot.settings,
    employee: {
      joiningDate: snap.joiningDate,
      lastWorkingDate: snap.lastWorkingDate,
      gender: snap.gender,
      workState: snap.state,
      pfApplicable: snap.pfApplicable,
      esiApplicable: snap.esiApplicable,
    },
    assignment: entry.assignment,
    components: componentMap(run.snapshot),
    attendance: entry.attendance,
    rules: rulesFromSnapshot(run.snapshot, snap.state),
    oneOffs: entry.oneOffs || [],
    tds: entry.tds || 0,
    carryOvers: entry.carryOvers || [],
  });
  if (entry.assignment?.revisedInMonth) {
    result.flags.push({ level: "warning", code: "revised_in_month", message: `Salary revised on ${entry.assignment.effectiveFrom}: the whole month uses the new salary. Add an adjustment line for any difference.` });
  }
  return {
    result,
    blocking: result.flags.filter((f) => f.level === "blocking").length,
    warnings: result.flags.filter((f) => f.level === "warning").length,
  };
};

const claimCalculation = async (id) => {
  const now = new Date();
  const run = await PayrollRun.findOneAndUpdate(
    { _id: id, status: { $in: ["draft", "calculated", "under_review"] }, $or: [{ calculatingSince: null }, { calculatingSince: { $lt: new Date(now.getTime() - CALC_TIMEOUT_MS) } }] },
    { $set: { calculatingSince: now } },
    { returnDocument: "after" }
  ).lean();
  if (run) return run;
  const current = await runOr404(id);
  assertTransition(current, "calculate");
  throw fail(409, "A calculation of this run is already in progress.");
};

export const calculateRun = async (id, user) => {
  const run = await claimCalculation(id);
  try {
    const settings = runSettingsOf(await settingsForCompany(run.company));
    // Simple mode reads no statutory rules (and so creates none).
    const rules = settings.mode === "simple" ? { PF: null, ESI: null, PT: new Map(), LWF: new Map() } : await rulesForMonth(run.month);
    const components = await componentsFor(run.company);
    const employees = await employeesForMonth(run.company, run.month);
    const locations = new Map(
      (await Location.find({ _id: { $in: employees.map((e) => e.locationId).filter(Boolean) } }).select("name address.state").lean()).map((l) => [String(l._id), l])
    );
    const lop = await runInputs.lop(employees, run.month);
    const [tdsBy, carryBy] = [await runInputs.tds(run.company, run.month), await runInputs.carryOvers(run.company, run.month)];
    const existing = new Map((await PayrollEntry.find({ run: run._id }).select("employee oneOffs").lean()).map((e) => [String(e.employee), e]));

    const usedRules = new Map();
    const use = (rule) => rule && usedRules.set(String(rule._id), rule);
    use(rules.PF);
    use(rules.ESI);
    const company = await Company.findById(run.company).select("name legalName address pan").lean();
    const address = company?.address || {};
    const snapshot = {
      company: {
        name: company?.name || "",
        legalName: company?.legalName || company?.name || "",
        address: [address.addressLine1, address.addressLine2, address.city, [address.state, address.postalCode].filter(Boolean).join(" ")].filter(Boolean).join(", "),
        pan: company?.pan || "",
      },
      settings,
      rules: [],
      components: components.map((c) => ({ code: c.code, name: c.name, type: c.type, taxable: c.taxable, pfWage: c.pfWage, esiWage: c.esiWage })),
      unverifiedAtApproval: [],
    };

    const excluded = [];
    const entries = [];
    const monthLast = monthEnd(run.month);
    for (const employee of employees) {
      const id = String(employee._id);
      const lastWorking = dateKey(employee.employment?.lastWorkingDate);
      const lastPaid = lastWorking && lastWorking < monthLast ? lastWorking : monthLast;
      const assignment = await assignmentOn(employee._id, lastPaid);
      if (!assignment) {
        excluded.push({ employee: employee._id, employeeId: employee.employeeId || "", name: employeeName(employee), reason: "No salary assignment in force this month." });
        continue;
      }
      const location = employee.locationId ? locations.get(String(employee.locationId)) : null;
      const state = locationStateOf(location);
      if (state) {
        use(rules.PT.get(stateKey(state)));
        use(rules.LWF.get(stateKey(state)));
      }
      const attendance = lopInputOf(lop.get(id) || {}, settings.deductAbsences);
      entries.push({
        employee: employee._id,
        employeeSnapshot: employeeSnapshotOf(employee, location),
        assignment: {
          _id: assignment._id,
          annualCtc: assignment.annualCtc,
          monthlyCtc: assignment.monthlyCtc,
          gross: assignment.gross,
          earnings: assignment.earnings,
          lines: assignment.lines,
          effectiveFrom: assignment.effectiveFrom,
          templateName: assignment.templateName,
          revisedInMonth: assignment.effectiveFrom > `${run.month}-01` && assignment.effectiveFrom.slice(0, 7) === run.month && Boolean(assignment.revisionOf),
        },
        attendance: {
          lopDays: attendance.lopDays,
          absencesDeducted: attendance.absencesDeducted,
          notDeductedDays: attendance.notDeductedDays,
          workingDays: attendance.workingDays ?? null,
          leaveDays: attendance.leaveDays ?? null,
          paidLeaveDays: attendance.paidLeaveDays ?? null,
          leaveLopDays: attendance.leaveLopDays ?? 0,
          absentDays: attendance.absentDays ?? 0,
          halfDayLopDays: attendance.halfDayLopDays ?? 0,
          lopDates: attendance.lopDates,
          notDeductedDates: attendance.notDeductedDates,
        },
        oneOffs: existing.get(id)?.oneOffs || [],
        tds: tdsBy.get(id) || 0,
        carryOvers: carryBy.get(id) || [],
      });
    }
    snapshot.rules = [...usedRules.values()].map(ruleSnapshotOf);
    const runForCalc = { ...run, snapshot };
    for (const entry of entries) Object.assign(entry, computeEntry(runForCalc, entry));

    const included = new Set(entries.map((e) => String(e.employee)));
    const gone = [...existing.keys()].filter((key) => !included.has(key));
    if (gone.length) await PayrollEntry.deleteMany({ run: run._id, employee: { $in: gone } });
    if (entries.length) {
      await PayrollEntry.bulkWrite(
        entries.map((entry) => ({
          updateOne: {
            filter: { run: run._id, employee: entry.employee },
            update: {
              $set: { ...entry, company: run.company, month: run.month, published: false, publishedAt: null },
              $setOnInsert: { run: run._id },
            },
            upsert: true,
          },
        })),
        { ordered: false }
      );
    }

    const totals = totalsOf(entries);
    const note = [`${entries.length} employee(s)`, excluded.length ? `${excluded.length} left out` : "", totals.blocking ? `${totals.blocking} blocking` : ""].filter(Boolean).join(", ");
    const updated = await PayrollRun.findOneAndUpdate(
      { _id: run._id, calculatingSince: run.calculatingSince },
      {
        $set: {
          status: "calculated",
          snapshot,
          totals,
          excluded,
          calculatedBy: user._id,
          calculatedAt: new Date(),
          paymentDate: paymentDateFor(run.month, settings.paymentDay),
          calculatingSince: null,
          submittedBy: null,
          submittedAt: null,
        },
        $addToSet: { preparers: user._id },
        $push: { history: history(run.status === "draft" ? "calculated" : "recalculated", run.status, "calculated", user, note) },
      },
      { returnDocument: "after" }
    ).lean();
    if (!updated) throw fail(409, "The run changed during the calculation. Calculate again.");
    return updated;
  } finally {
    await PayrollRun.updateOne({ _id: run._id, calculatingSince: run.calculatingSince }, { $set: { calculatingSince: null } });
  }
};

// ---------------------------------------------------------------- inputs

// Saves changed inputs of one entry, recalculates it and the run totals;
// a run under review goes back to calculated; the user becomes a preparer.
const saveEntryInputs = async (run, entry, patch, user, note) => {
  const computed = computeEntry(run, { ...entry, ...patch });
  await PayrollEntry.updateOne({ _id: entry._id }, { $set: { ...patch, ...computed } });
  const entries = await PayrollEntry.find({ run: run._id }).select("result blocking warnings").lean();
  const toStatus = run.status === "draft" ? "draft" : "calculated";
  await PayrollRun.updateOne(
    { _id: run._id, status: run.status },
    {
      $set: { totals: totalsOf(entries), status: toStatus, ...(run.status === "under_review" ? { submittedBy: null, submittedAt: null } : {}) },
      $addToSet: { preparers: user._id },
      $push: { history: history("inputs_changed", run.status, toStatus, user, `${entry.employeeSnapshot?.employeeId || "Entry"}: ${note}`) },
    }
  );
};

// For other inputs kept outside the run (TDS): when the run is already
// calculated, update that employee's entry now. Before the first
// calculation nothing is needed (it reads them then).
export const refreshEntry = async (runId, employeeId, patch, user, note) => {
  const run = await runOr404(runId);
  assertTransition(run, "edit_inputs");
  if (!run.snapshot?.settings) return null;
  const entry = await PayrollEntry.findOne({ run: run._id, employee: employeeId }).lean();
  if (!entry) return null;
  await saveEntryInputs(run, entry, patch, user, note);
  return getEntry(run._id, entry._id);
};

// ---------------------------------------------------------------- one-off lines

const changeEntry = async (runId, entryId, user, change) => {
  const run = await runOr404(runId);
  assertTransition(run, "edit_inputs");
  if (!run.snapshot?.settings) throw fail(409, "Calculate the run first.");
  const entry = await getEntry(run._id, entryId);
  const own = await Employee.exists({ _id: entry.employee, user: user._id });
  if (own) throw fail(403, "You can't change your own pay; someone else with payroll.manage must.");
  await saveEntryInputs(run, entry, { oneOffs: change(entry.oneOffs || []) }, user, "one-off lines changed");
  return getEntry(run._id, entry._id);
};

export const addOneOff = async (runId, entryId, body, user) => {
  const line = normaliseOneOff(body);
  return changeEntry(runId, entryId, user, (list) => [...list, { ...line, by: user._id, at: new Date() }]);
};

export const removeOneOff = async (runId, entryId, lineId, user) =>
  changeEntry(runId, entryId, user, (list) => {
    const kept = list.filter((item) => String(item._id) !== String(lineId));
    if (kept.length === list.length) throw fail(404, "Line not found.");
    return kept;
  });

// ---------------------------------------------------------------- workflow

// Active holders of any of the permissions (user ids), less `except`.
const peopleWith = async (codes, except = []) => {
  const skip = new Set(except.filter(Boolean).map(String));
  const ids = new Set();
  for (const code of codes) for (const id of await findUsersWithPermission(code)) if (!skip.has(String(id))) ids.add(String(id));
  return [...ids].map((id) => ({ _id: id }));
};

const runNotice = (users, type, title, message, run) =>
  users.map((u) => ({ recipientRole: "user", recipient: u._id, type, title, message, link: `/payroll?run=${run._id}` }));

const transition = async (run, action, to, user, { set = {}, note = "" } = {}) => {
  const updated = await PayrollRun.findOneAndUpdate(
    { _id: run._id, status: run.status, calculatingSince: null },
    { $set: { status: to, ...set }, $push: { history: history(action, run.status, to, user, note) } },
    { returnDocument: "after" }
  ).lean();
  if (!updated) throw fail(409, "The run changed at the same time (or a calculation is running). Reload and try again.");
  return updated;
};

export const submitRun = async (id, user) => {
  const run = await runOr404(id);
  assertTransition(run, "submit");
  if (run.totals?.blocking > 0) throw fail(409, `${run.totals.blocking} employee(s) have a blocking issue. Fix them and recalculate before submitting.`);
  const updated = await transition(run, "submitted", "under_review", user, { set: { submittedBy: user._id, submittedAt: new Date() } });
  const company = await Company.findById(run.company).select("name").lean();
  const reviewers = await peopleWith(["payroll.approve"], [...(run.preparers || []), run.createdBy]);
  await notify(runNotice(reviewers, "PAYROLL_REVIEW", "Payroll to review", `Payroll for ${company?.name || "a company"}, ${run.month} is ready for your review.`, run)).catch(() => {});
  return updated;
};

export const returnRun = async (id, body, user) => {
  const run = await runOr404(id);
  assertTransition(run, "return");
  const note = String(body?.note ?? "").trim();
  if (!note) throw fail(400, "Say what needs changing.", { note: "Required." });
  if (note.length > 500) throw fail(400, "Note must not exceed 500 characters.", { note: "At most 500 characters." });
  const updated = await transition(run, "returned", "calculated", user, { set: { submittedBy: null, submittedAt: null }, note });
  const preparers = await peopleWith(["payroll.manage"], [user._id]);
  const wanted = new Set([...(run.preparers || []), run.createdBy].map(String));
  await notify(runNotice(preparers.filter((u) => wanted.has(String(u._id))), "PAYROLL_RETURNED", "Payroll returned", `Payroll for ${run.month} was returned: ${note}`, run)).catch(() => {});
  return updated;
};

export const approveRun = async (id, user) => {
  const run = await runOr404(id);
  const ids = (run.snapshot?.rules || []).map((r) => r.rule);
  const current = new Map((await StatutoryRule.find({ _id: { $in: ids } }).select("version status").lean()).map((r) => [String(r._id), r]));
  const allowed = allowUnverifiedRules();
  const unverified = approvalCheck({ run, user, allowUnverified: allowed, current, settings: runSettingsOf(await settingsForCompany(run.company)) });
  const note = unverified.length ? `Approved with rules not verified (allowed on this development database): ${unverified.join(", ")}` : "";
  const updated = await transition(run, "approved", "approved", user, { set: { approvedBy: user._id, approvedAt: new Date(), "snapshot.unverifiedAtApproval": unverified }, note });
  const preparers = await peopleWith(["payroll.manage"], [user._id]);
  const wanted = new Set([...(run.preparers || []), run.createdBy].map(String));
  await notify(runNotice(preparers.filter((u) => wanted.has(String(u._id))), "PAYROLL_APPROVED", "Payroll approved", `Payroll for ${run.month} was approved. It can be locked and the payslips released.`, run)).catch(() => {});
  return { run: updated, unverified };
};

// Locking is final: hooks run after it (payslips, notifications).
export const afterLock = { handlers: [] };

export const lockRun = async (id, user) => {
  const run = await runOr404(id);
  assertTransition(run, "lock");
  // Only once the month is over: later attendance in it would otherwise
  // never be paid or recovered.
  if (run.month >= todayStr().slice(0, 7)) throw fail(409, `Payroll for ${run.month} can be locked once the month has ended.`);
  const at = new Date();
  const updated = await transition(run, "locked", "locked", user, { set: { lockedBy: user._id, lockedAt: at } });
  await PayrollEntry.updateMany({ run: run._id }, { $set: { published: true, publishedAt: at } });
  for (const handler of afterLock.handlers) {
    try {
      await handler(updated, user);
    } catch (error) {
      logger.error("After-lock step failed", { error: error });
    }
  }
  return updated;
};

export { assertApprover };
