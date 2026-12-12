// The payroll calculation for one employee and month. Pure: everything it
// uses is passed in (and stored in the run's snapshot), so a payslip can be
// recomputed and explained from the snapshot alone.
//
// Days
//   basis        the company's proration basis: the month's calendar days,
//                or a fixed 26 or 30
//   employed     days in employment this month: for the calendar basis the
//                calendar days from joining (or the 1st) to leaving (or the
//                last day); for a fixed basis, the basis less the calendar
//                days outside employment (never below 0)
//   paid         employed - LOP days (LOP from the leave module's feed:
//                unpaid leave, absences, missing half days)
//
// Earnings: each structure earning is paid for the days employed
// (monthly × employed / basis): that is the payslip's gross. Loss of pay
// is a deduction line: per earning, (employed share) - (paid share), so
// the PF / ESI / PT wages use what was actually earned.
// Every amount is rounded once, with the company's rounding.
//
// Simple mode (settings.mode "simple"): no PF, ESI, PT, LWF or TDS and no
// work-state check; an employee marked PF- or ESI-applicable gets a
// warning, never a deduction. Fixed structure deductions and one-off lines
// still apply.
//
// Statutory deductions use only the rule parameters passed in. Flags:
//   blocking  the run can't be approved until it is fixed (no work state,
//             a missing PF / ESI rule, deductions above earnings)
//   warning   shown, doesn't block
// The result always reconciles: gross - total deductions = net.
import { prorateRounded, sum } from "./money.js";
import { basisDays } from "./payrollSettingsRules.js";
import { esiFor, lwfFor, pfFor, ptFor } from "./statutoryRules.js";

export const ONE_OFF_KINDS = Object.freeze(["adjustment", "bonus", "reimbursement", "other_deduction"]);
export const ONE_OFF_LABELS = Object.freeze({ adjustment: "Adjustment", bonus: "Bonus / Incentive", reimbursement: "Reimbursement", other_deduction: "Other Deductions" });

const daysInMonth = (month) => {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
};
const dayDiff = (from, to) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000);

export const employmentDays = ({ month, joiningDate, lastWorkingDate = null, prorationBasis }) => {
  const monthDays = daysInMonth(month);
  const first = `${month}-01`;
  const last = `${month}-${String(monthDays).padStart(2, "0")}`;
  const start = joiningDate && joiningDate > first ? joiningDate : first;
  const end = lastWorkingDate && lastWorkingDate < last ? lastWorkingDate : last;
  const calendarEmployed = end < start ? 0 : dayDiff(start, end) + 1;
  const basis = basisDays(prorationBasis, month);
  const employed = prorationBasis === "calendar" ? calendarEmployed : Math.max(0, basis - (monthDays - calendarEmployed));
  return { monthDays, basis, employed, start, end, calendarEmployed };
};

const flag = (level, code, message) => ({ level, code, message });

export const calculatePayslip = ({
  month,
  settings,
  employee,
  assignment,
  components,
  attendance = {},
  rules = {},
  oneOffs = [],
  tds = 0,
  carryOvers = [],
}) => {
  const rounding = settings.rounding;
  const flags = [];
  const comp = (code) => components.get(code) || {};
  const days = employmentDays({ month, joiningDate: employee.joiningDate, lastWorkingDate: employee.lastWorkingDate, prorationBasis: settings.prorationBasis });
  const lopDays = Math.min(Number(attendance.lopDays || 0), days.employed);
  const paidDays = Math.max(0, days.employed - lopDays);
  if (Number(attendance.lopDays || 0) > days.employed) flags.push(flag("warning", "lop_capped", `LOP of ${attendance.lopDays} days is more than the ${days.employed} days employed; capped.`));

  // Structure earnings: employed share (shown) and paid share (earned).
  const lines = (assignment.earnings || []).map((line) => {
    const employed = prorateRounded(line.amount, days.employed, days.basis, rounding);
    const earned = prorateRounded(line.amount, paidDays, days.basis, rounding);
    return { code: line.code, name: line.name, rate: line.amount, amount: employed, earned, lop: employed - earned };
  });
  const earnedOf = (key) => sum(lines.filter((l) => comp(l.code)[key]).map((l) => l.earned));
  const rateOf = (key) => sum(lines.filter((l) => comp(l.code)[key]).map((l) => l.rate));

  const earnings = lines.map(({ code, name, rate, amount }) => ({ code, name, rate, amount, kind: "structure" }));
  const deductions = [];
  const employer = [];

  // One-off lines and carry-overs (positive: earning; negative: deduction).
  let extraWage = 0;
  for (const item of oneOffs) {
    const label = item.reason ? `${ONE_OFF_LABELS[item.kind]}: ${item.reason}` : ONE_OFF_LABELS[item.kind];
    if (item.kind === "other_deduction") deductions.push({ code: "OTHER_DEDUCTIONS", name: label, amount: item.amount, kind: "one_off" });
    else if (item.kind === "adjustment" && item.amount < 0) deductions.push({ code: "ADJUSTMENT", name: label, amount: -item.amount, kind: "one_off" });
    else {
      earnings.push({ code: item.kind === "bonus" ? "BONUS" : item.kind === "reimbursement" ? "REIMBURSEMENT" : "ADJUSTMENT", name: label, rate: null, amount: item.amount, kind: "one_off" });
      if (item.kind !== "reimbursement") extraWage += item.amount;
    }
  }
  for (const item of carryOvers) {
    if (item.amount === 0) continue;
    if (item.amount > 0) {
      earnings.push({ code: "ARREARS", name: item.label, rate: null, amount: item.amount, kind: "carry_over" });
      extraWage += item.amount;
    } else {
      deductions.push({ code: "RECOVERY", name: item.label, amount: -item.amount, kind: "carry_over" });
    }
  }

  // Loss of pay.
  const lopAmount = sum(lines.map((l) => l.lop));
  if (lopAmount > 0) deductions.unshift({ code: "LOP", name: `Loss of Pay (${lopDays} day${lopDays === 1 ? "" : "s"})`, amount: lopAmount, kind: "lop" });

  // Statutory.
  const simple = settings.mode === "simple";
  const statutory = { pf: null, esi: null, pt: null, lwf: null };
  if (simple) {
    const marked = [employee.pfApplicable && "PF", employee.esiApplicable && "ESI"].filter(Boolean);
    if (marked.length) flags.push(flag("warning", "simple_mode_statutory", `Marked ${marked.join(" and ")}-applicable, but simple mode applies no statutory deductions.`));
  } else if (employee.pfApplicable) {
    if (!rules.PF) flags.push(flag("blocking", "no_pf_rule", "No PF rule in force for this month."));
    else {
      statutory.pf = pfFor(earnedOf("pfWage"), rules.PF);
      deductions.push({ code: "PF", name: "Provident Fund", amount: statutory.pf.employee, kind: "statutory" });
      employer.push({ code: "EMPLOYER_PF", name: "Employer PF", amount: statutory.pf.employer, detail: { eps: statutory.pf.eps, epf: statutory.pf.epf } });
    }
  }
  const esiRateWage = rateOf("esiWage");
  if (simple) {
    // nothing
  } else if (employee.esiApplicable) {
    if (!rules.ESI) flags.push(flag("blocking", "no_esi_rule", "No ESI rule in force for this month."));
    else {
      statutory.esi = esiFor(esiRateWage, earnedOf("esiWage"), rules.ESI);
      if (statutory.esi) {
        deductions.push({ code: "ESI", name: "ESI", amount: statutory.esi.employee, kind: "statutory" });
        employer.push({ code: "EMPLOYER_ESI", name: "Employer ESI", amount: statutory.esi.employer });
      }
    }
  } else if (rules.ESI && esiRateWage > 0 && esiRateWage <= rules.ESI.wageLimit) {
    flags.push(flag("warning", "esi_not_registered", "The ESI wage is within the ESI limit, but the employee isn't marked ESI-applicable."));
  }

  const wage = sum(lines.map((l) => l.earned)) + extraWage;
  if (simple) {
    // no professional tax or LWF
  } else if (!employee.workState) {
    flags.push(flag("blocking", "no_state", "The work location has no state, so professional tax and LWF can't be worked out. Set the location's state and recalculate."));
  } else {
    if (rules.PT) {
      const amount = ptFor(wage, month, employee.gender, rules.PT);
      statutory.pt = { state: employee.workState, wage, amount };
      if (amount > 0) deductions.push({ code: "PT", name: "Professional Tax", amount, kind: "statutory" });
    } else {
      flags.push(flag("warning", "no_pt_rule", `No professional tax rule for ${employee.workState}: none deducted.`));
    }
    if (rules.LWF) {
      const lwf = lwfFor(wage, month, rules.LWF);
      statutory.lwf = { state: employee.workState, wage, ...lwf };
      if (lwf.employee > 0) deductions.push({ code: "LWF", name: "Labour Welfare Fund", amount: lwf.employee, kind: "statutory" });
      if (lwf.employer > 0) employer.push({ code: "EMPLOYER_LWF", name: "Employer LWF", amount: lwf.employer });
    }
  }

  if (tds > 0 && !simple) deductions.push({ code: "TDS", name: "TDS", amount: tds, kind: "tds" });
  for (const line of (assignment.lines || []).filter((l) => l.type === "deduction" && l.amount > 0)) {
    deductions.push({ code: line.code, name: line.name, amount: line.amount, kind: "structure" });
  }

  const gross = sum(earnings.map((e) => e.amount));
  const totalDeductions = sum(deductions.map((d) => d.amount));
  const net = gross - totalDeductions;
  if (net < 0) flags.push(flag("blocking", "negative_net", "Deductions are more than the earnings this month."));
  if (days.employed === 0) flags.push(flag("warning", "not_employed", "Not employed on any day this month."));
  if (gross - totalDeductions !== net) throw new Error("Payslip doesn't reconcile.");

  return {
    days: {
      monthDays: days.monthDays,
      basis: days.basis,
      employed: days.employed,
      lop: lopDays,
      paid: paidDays,
      working: attendance.workingDays ?? null,
      leave: attendance.leaveDays ?? null,
      paidLeave: attendance.paidLeaveDays ?? null,
    },
    earnings,
    deductions,
    employer,
    gross,
    totalDeductions,
    net,
    employerTotal: sum(employer.map((e) => e.amount)),
    statutory,
    mode: simple ? "simple" : "statutory",
    flags,
  };
};

// Checks a stored result: integers and earnings - deductions = net.
export const reconciles = (result) =>
  [result.gross, result.totalDeductions, result.net, ...result.earnings.map((e) => e.amount), ...result.deductions.map((d) => d.amount)].every(Number.isSafeInteger) &&
  sum(result.earnings.map((e) => e.amount)) === result.gross &&
  sum(result.deductions.map((d) => d.amount)) === result.totalDeductions &&
  result.gross - result.totalDeductions === result.net;
