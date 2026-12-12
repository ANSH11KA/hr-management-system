// Payroll run rules. Pure.
import { RUN_STATUS_LABELS } from "../models/PayrollRun.js";
import { ONE_OFF_KINDS } from "./payrollEngine.js";
import { toPaise, sum } from "./money.js";

const fail = (statusCode, message, fields) => Object.assign(new Error(message), { statusCode, ...(fields ? { fields } : {}) });

// Which statuses each action starts from.
export const TRANSITIONS = Object.freeze({
  calculate: ["draft", "calculated", "under_review"],
  edit_inputs: ["draft", "calculated", "under_review"],
  submit: ["calculated"],
  return: ["under_review"],
  approve: ["under_review"],
  lock: ["approved"],
});

export const assertTransition = (run, action) => {
  const from = TRANSITIONS[action];
  if (!from) throw fail(400, `Unknown action: ${action}.`);
  if (!from.includes(run.status)) {
    const label = RUN_STATUS_LABELS[run.status] || run.status;
    if (["approved", "locked"].includes(run.status) && ["calculate", "edit_inputs"].includes(action)) {
      throw fail(409, `The run is ${label.toLowerCase()}: it can't be recalculated or changed.`);
    }
    throw fail(409, `This can't be done while the run is ${label.toLowerCase()}.`);
  }
};

const ids = (list) => (list || []).map((id) => String(id?._id || id));

// The approver must not have prepared the run in any way.
export const assertApprover = (run, user) => {
  const preparers = new Set([...ids(run.preparers), String(run.createdBy?._id || run.createdBy)]);
  if (preparers.has(String(user._id))) throw fail(403, "You prepared this run (created, calculated or changed it); someone else must approve it.");
};

export const ruleLabel = (rule) => `${rule.kind}${rule.state ? ` ${rule.state}` : ""} (version ${rule.version})`;

// What the leave module's month (leaveRules.lopForMonth) means for pay.
// Unpaid leave (half days as half) is always loss of pay; absences without
// leave and missing halves of half days only when deductAbsences is on.
// When they aren't deducted they are kept, shown as "not deducted".
// A feed with no breakdown (lopDays only) is taken as it is.
export const lopInputOf = (feed = {}, deductAbsences = false) => {
  const days = (feed.days || []).map((d) => ({ date: d.date, days: d.days, reason: d.reason }));
  const absence = (d) => d.reason === "absent" || d.reason === "half_day";
  const round = (n) => Math.round(n * 100) / 100;
  if (deductAbsences || feed.leaveLopDays === undefined) {
    return { ...feed, lopDays: Number(feed.lopDays ?? 0), absencesDeducted: true, notDeductedDays: 0, lopDates: days, notDeductedDates: [] };
  }
  const notDeducted = round(Number(feed.absentDays || 0) + Number(feed.halfDayLopDays || 0));
  return {
    ...feed,
    lopDays: Number(feed.leaveLopDays || 0),
    absencesDeducted: false,
    notDeductedDays: notDeducted,
    lopDates: days.filter((d) => !absence(d)),
    notDeductedDates: days.filter(absence),
  };
};

// Approval checks on the run's snapshot. current: Map(ruleId -> { version })
// as stored now; settings: the company's payroll settings now (as a run
// uses them). Returns the unverified labels approval goes ahead with (only
// when allowUnverified), or throws.
export const approvalCheck = ({ run, user, allowUnverified, current, settings = null }) => {
  assertTransition(run, "approve");
  assertApprover(run, user);
  if (settings) {
    // Runs calculated before these settings existed used statutory mode
    // and deducted absences.
    const used = run.snapshot?.settings || {};
    const usedMode = used.mode || "statutory";
    const usedAbsences = used.deductAbsences ?? true;
    if (usedMode !== settings.mode) throw fail(409, `The payroll mode changed to ${settings.mode} since the calculation. Recalculate first.`);
    if (usedAbsences !== settings.deductAbsences) throw fail(409, "The setting for deducting absences changed since the calculation. Recalculate first.");
  }
  if (run.totals?.blocking > 0) {
    throw fail(409, `${run.totals.blocking} employee${run.totals.blocking === 1 ? " has" : "s have"} a blocking issue. Fix them and recalculate before approving.`);
  }
  const changed = run.snapshot.rules.filter((r) => current.get(String(r.rule))?.version !== r.version);
  if (changed.length) throw fail(409, `Statutory rules changed since the calculation: ${changed.map(ruleLabel).join(", ")}. Recalculate first.`);
  const unverified = run.snapshot.rules.filter((r) => current.get(String(r.rule))?.status !== "verified").map(ruleLabel);
  if (unverified.length && !allowUnverified) {
    throw fail(409, `Approval refused: these statutory rules are not verified: ${unverified.join(", ")}. Someone with payroll.manage or payroll.approve must verify them first.`);
  }
  return unverified;
};

// A one-off line: adjustment may be negative (a deduction); the others are
// positive. A reason is always needed.
export const normaliseOneOff = (body = {}) => {
  const errors = {};
  if (!ONE_OFF_KINDS.includes(body.kind)) errors.kind = "Choose adjustment, bonus / incentive, reimbursement or other deduction.";
  let amount;
  try {
    amount = toPaise(body.amount, { label: "Amount", allowNegative: body.kind === "adjustment" });
    if (amount === 0) errors.amount = "Amount can't be zero.";
  } catch (error) {
    errors.amount = error.message;
  }
  const reason = String(body.reason ?? "").trim();
  if (!reason) errors.reason = "Give a reason.";
  else if (reason.length > 200) errors.reason = "Reason must not exceed 200 characters.";
  if (Object.keys(errors).length) throw fail(400, "Please correct the line.", errors);
  return { kind: body.kind, amount, reason };
};

// A run can be for the current month or an earlier one.
export const assertRunMonth = (month, today) => {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(String(month || ""))) throw fail(400, "Month must be YYYY-MM.", { month: "Choose a month." });
  if (month > today.slice(0, 7)) throw fail(400, "A payroll run can't be for a future month.", { month: "This month or earlier." });
};

// The pay date shown on payslips: the company's pay day in the next month.
export const paymentDateFor = (month, paymentDay) => {
  const [y, m] = month.split("-").map(Number);
  const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
  return `${next}-${String(paymentDay).padStart(2, "0")}`;
};

export const totalsOf = (entries) => ({
  employees: entries.length,
  gross: sum(entries.map((e) => e.result?.gross ?? 0)),
  deductions: sum(entries.map((e) => e.result?.totalDeductions ?? 0)),
  net: sum(entries.map((e) => e.result?.net ?? 0)),
  employer: sum(entries.map((e) => e.result?.employerTotal ?? 0)),
  blocking: entries.filter((e) => e.blocking > 0).length,
  warnings: entries.filter((e) => e.warnings > 0).length,
});

// The rule versions a calculation used, for the snapshot.
export const ruleSnapshotOf = (rule) =>
  rule && {
    rule: rule._id,
    kind: rule.kind,
    state: rule.state || "",
    effectiveFrom: rule.effectiveFrom,
    version: rule.version,
    params: rule.params,
    source: rule.source,
    status: rule.status,
    verifiedBy: rule.verifiedBy?._id || rule.verifiedBy || null,
    verifiedByName: rule.verifiedBy?.name || "",
    verifiedAt: rule.verifiedAt || null,
  };
