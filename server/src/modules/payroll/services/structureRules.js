// Salary structures (templates) and the split of an annual CTC. Pure.
//
// A template is a list of lines, each a company component with its
// calculation for this template:
//   earnings: fixed, percent_of_basic, percent_of_gross, remainder
//   deductions: fixed (a monthly deduction, e.g. a canteen charge)
// Exactly one remainder line; a BASIC line that is fixed or % of gross.
//
// CTC split (computeBreakdown): monthly CTC = annual CTC / 12. The
// monthly gross is the largest gross whose employer contributions (PF and
// ESI from the rules in force) fit: gross + employer PF + employer ESI <=
// monthly CTC. Any leftover paisa is shown as "CTC rounding" so the
// split adds up exactly. Each line is rounded with the company's rounding;
// the remainder line takes what is left.
import { divRound, percentRounded, roundTo, sum } from "./money.js";
import { esiFor, pfFor, ptFor } from "./statutoryRules.js";

const fail = (message, fields) => Object.assign(new Error(message), { statusCode: 400, ...(fields ? { fields } : {}) });

// A work location's state (Location.address.state). PT and LWF follow it.
export const locationStateOf = (location) => String(location?.address?.state || "").trim();

// PF / ESI coverage from the employee record (Employee.statutory:
// pfApplicable, esicApplicable). Payroll calls the ESI flag esiApplicable.
export const statutoryFlagsOf = (employee) => ({
  pfApplicable: Boolean(employee?.statutory?.pfApplicable),
  esiApplicable: Boolean(employee?.statutory?.esicApplicable),
});

export const TEMPLATE_CALCULATIONS = Object.freeze({
  earning: ["fixed", "percent_of_basic", "percent_of_gross", "remainder"],
  deduction: ["fixed"],
});

// body.lines: [{ component (id) | code, calculation?, rate?, amount? }]
// components: the company's components (lean). Returns { name, description, lines }.
export const normaliseTemplate = (body = {}, components = []) => {
  const errors = {};
  const name = String(body.name ?? "").trim();
  if (!name) errors.name = "Name is required.";
  else if (name.length > 80) errors.name = "Name must not exceed 80 characters.";
  const description = String(body.description ?? "").trim().slice(0, 500);
  const sent = Array.isArray(body.lines) ? body.lines : [];
  if (!sent.length) errors.lines = "Add the components this structure pays.";
  const byId = new Map(components.map((c) => [String(c._id), c]));
  const byCode = new Map(components.map((c) => [c.code, c]));
  const seen = new Set();
  const lines = sent.map((line, index) => {
    const component = byId.get(String(line?.component)) || byCode.get(String(line?.code || "").toUpperCase());
    const at = (key, message) => {
      errors[`lines.${index}.${key}`] = message;
    };
    if (!component) {
      at("component", "Choose a component.");
      return null;
    }
    if (!component.active) at("component", `${component.name} is switched off.`);
    if (seen.has(component.code)) at("component", `${component.name} is listed twice.`);
    seen.add(component.code);
    const allowed = TEMPLATE_CALCULATIONS[component.type] || [];
    const calculation = line.calculation ?? component.calculation;
    if (!allowed.includes(calculation)) {
      at("calculation", component.type === "earning" ? `${component.name}: choose fixed, % of basic, % of gross or remainder.` : `${component.name} can't be part of a structure.`);
      return null;
    }
    const out = { component: component._id, code: component.code, name: component.name, type: component.type, calculation, rate: "", amount: 0 };
    if (calculation === "percent_of_basic" || calculation === "percent_of_gross") {
      const rate = String(line.rate ?? component.rate ?? "").trim();
      if (!/^\d+(\.\d{1,6})?$/.test(rate) || Number(rate) <= 0 || Number(rate) > 100) at("rate", "Rate must be more than 0 and at most 100.");
      out.rate = rate;
    } else if (calculation === "fixed") {
      const amount = line.amount ?? component.amount;
      if (!Number.isSafeInteger(amount) || amount < 0) at("amount", "Amount must be whole, non-negative paise.");
      out.amount = amount;
    }
    return out;
  });
  const valid = lines.filter(Boolean);
  const remainders = valid.filter((l) => l.calculation === "remainder");
  if (remainders.length !== 1) errors.lines = "Exactly one earning must take the remainder (e.g. Special Allowance).";
  const basic = valid.find((l) => l.code === "BASIC");
  if (!basic) errors.lines = "A structure needs a Basic line.";
  else if (!["fixed", "percent_of_gross"].includes(basic.calculation)) errors.lines = "Basic must be a fixed amount or a % of gross.";
  const grossShare = valid.filter((l) => l.calculation === "percent_of_gross").reduce((total, l) => total + Number(l.rate), 0);
  const basicRate = basic?.calculation === "percent_of_gross" ? Number(basic.rate) : 0;
  const ofBasic = valid.filter((l) => l.calculation === "percent_of_basic").reduce((total, l) => total + Number(l.rate), 0);
  if (grossShare + (basicRate * ofBasic) / 100 > 100) errors.lines = "The percentages add up to more than the gross.";
  if (Object.keys(errors).length) throw fail("Please correct the salary structure.", errors);
  return { name, description, lines: valid };
};

// Monthly earnings for a given gross. Returns { earnings, remainder } or
// null when the fixed and percentage lines already exceed the gross.
export const earningsForGross = (lines, gross, rounding) => {
  const earn = lines.filter((l) => l.type === "earning");
  const amounts = new Map();
  for (const line of earn) {
    if (line.calculation === "fixed") amounts.set(line.code, line.amount);
    if (line.calculation === "percent_of_gross") amounts.set(line.code, percentRounded(gross, line.rate, rounding));
  }
  const basic = amounts.get("BASIC") ?? 0;
  for (const line of earn) if (line.calculation === "percent_of_basic") amounts.set(line.code, percentRounded(basic, line.rate, rounding));
  const remainderLine = earn.find((l) => l.calculation === "remainder");
  const others = sum([...amounts.values()]);
  const remainder = gross - others;
  if (remainder < 0) return null;
  amounts.set(remainderLine.code, remainder);
  return earn.map((line) => ({ component: line.component, code: line.code, name: line.name, amount: amounts.get(line.code) }));
};

// The full split of an annual CTC.
//   lines        template lines (normaliseTemplate)
//   components   Map(code -> component) for the wage flags
//   rules        { PF, ESI, PT } params in force (PT for the work state, or null)
//   employee     { pfApplicable, esiApplicable, gender }
//   rounding     company rounding
export const computeBreakdown = ({ annualCtc, lines, components, rules = {}, employee = {}, rounding = { mode: "half_up", step: 100 }, month = null }) => {
  if (!Number.isSafeInteger(annualCtc) || annualCtc <= 0) throw fail("Annual CTC must be more than zero.", { annualCtc: "Enter the annual CTC." });
  const monthlyCtc = divRound(annualCtc, 12, "half_up");
  const flag = (code, key) => Boolean(components.get(code)?.[key]);

  const evaluate = (gross, withEsi) => {
    const earnings = earningsForGross(lines, gross, rounding);
    if (!earnings) return null;
    const pfWage = sum(earnings.filter((e) => flag(e.code, "pfWage")).map((e) => e.amount));
    const esiWage = sum(earnings.filter((e) => flag(e.code, "esiWage")).map((e) => e.amount));
    const pf = employee.pfApplicable && rules.PF ? pfFor(pfWage, rules.PF) : null;
    const esi = withEsi && employee.esiApplicable && rules.ESI ? esiFor(esiWage, esiWage, rules.ESI) : null;
    const employer = (pf?.employer ?? 0) + (esi?.employer ?? 0);
    return { gross, earnings, pfWage, esiWage, pf, esi, employer, total: gross + employer };
  };

  // Largest gross with total <= monthly CTC, ESI on or off.
  const solve = (withEsi) => {
    let gross = monthlyCtc;
    for (let i = 0; i < 25; i += 1) {
      const out = evaluate(gross, withEsi);
      if (!out) return null;
      const next = monthlyCtc - out.employer;
      if (next === gross) break;
      gross = Math.max(0, next);
    }
    let steps = 0;
    let out = evaluate(gross, withEsi);
    while (out && out.total > monthlyCtc && gross > 0 && steps < 5000) {
      gross -= 1;
      out = evaluate(gross, withEsi);
      steps += 1;
    }
    while (steps < 5000) {
      const up = evaluate(gross + 1, withEsi);
      if (!up || up.total > monthlyCtc) break;
      gross += 1;
      out = up;
      steps += 1;
    }
    return out && out.total <= monthlyCtc ? out : null;
  };

  let best = solve(false);
  // ESI applies when the ESI wage is within the limit: then solve with it.
  if (best && best.esiWage <= (rules.ESI?.wageLimit ?? -1) && employee.esiApplicable) best = solve(true);
  if (!best) throw fail("This CTC is too low for the structure's fixed amounts.", { annualCtc: "The CTC doesn't cover the fixed components and employer contributions." });

  const employer = [];
  if (best.pf) employer.push({ code: "EMPLOYER_PF", name: "Employer PF", amount: best.pf.employer });
  if (best.esi) employer.push({ code: "EMPLOYER_ESI", name: "Employer ESI", amount: best.esi.employer });
  const ctcRounding = monthlyCtc - best.total;

  // Estimated deductions: statutory (PF, ESI, PT for the work state when
  // known) and fixed deductions in the structure. Before TDS.
  const deductions = [];
  if (best.pf) deductions.push({ code: "PF", name: "Provident Fund", amount: best.pf.employee });
  if (best.esi) deductions.push({ code: "ESI", name: "ESI", amount: best.esi.employee });
  if (rules.PT) deductions.push({ code: "PT", name: "Professional Tax", amount: ptFor(best.gross, month || "2026-04", employee.gender, rules.PT) });
  for (const line of lines.filter((l) => l.type === "deduction")) deductions.push({ code: line.code, name: line.name, amount: line.amount });
  const totalDeductions = sum(deductions.map((d) => d.amount));

  return {
    annualCtc,
    monthlyCtc,
    gross: best.gross,
    earnings: best.earnings,
    employer,
    ctcRounding,
    deductions,
    totalDeductions,
    estimatedNet: best.gross - totalDeductions,
    pfWage: best.pfWage,
    esiWage: best.esiWage,
    notes: [
      "Estimated: before income tax (TDS), loss of pay and one-off lines.",
      ...(rules.PT ? [] : ["Professional tax not included: the work location's state has no PT rule, or it isn't known."]),
    ],
  };
};

// Rounds a rupee amount for display in the proposal script.
export const rupeesToPaise = (rupees) => roundTo(Math.round(Number(rupees) * 100), { mode: "none", step: 1 });
