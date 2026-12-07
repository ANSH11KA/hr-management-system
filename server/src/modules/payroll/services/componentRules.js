// Salary components, configurable per company. Pure.
//
//   type         earning | deduction | employer_contribution
//   calculation  how a salary structure line computes its monthly amount:
//                  fixed             a fixed monthly amount (amount, paise)
//                  percent_of_basic  rate% of the Basic line
//                  percent_of_gross  rate% of the monthly gross
//                  remainder         what is left of the gross (one per structure)
//                and, for built-in components only:
//                  statutory         PF, ESI, PT, LWF from the statutory rule sets
//                  per_run           entered for each payroll run (bonus, TDS, other deductions)
//                  lop               loss of pay, from paid days
//   taxable, pfWage, esiWage   whether it counts for income tax, the PF wage, the ESI wage
//
// Built-in components (system: true) keep their code and calculation; only
// the name (and, for earnings, the wage flags) can change.
import { parseRate, toPaise } from "./money.js";

export const COMPONENT_TYPES = Object.freeze(["earning", "deduction", "employer_contribution"]);
export const STRUCTURE_CALCULATIONS = Object.freeze(["fixed", "percent_of_basic", "percent_of_gross", "remainder"]);
export const SYSTEM_CALCULATIONS = Object.freeze(["statutory", "per_run", "lop"]);
export const CALCULATIONS = Object.freeze([...STRUCTURE_CALCULATIONS, ...SYSTEM_CALCULATIONS]);

const R = (rupees) => rupees * 100;

// The seed. Codes never change; the statutory ones are read by the
// calculation engine (statutoryKind).
export const DEFAULT_COMPONENTS = Object.freeze(
  [
    { code: "BASIC", name: "Basic", type: "earning", calculation: "percent_of_gross", rate: "50", taxable: true, pfWage: true, esiWage: true },
    { code: "HRA", name: "HRA", type: "earning", calculation: "percent_of_basic", rate: "40", taxable: true, pfWage: false, esiWage: true },
    { code: "CONVEYANCE", name: "Conveyance", type: "earning", calculation: "fixed", amount: R(1600), taxable: true, pfWage: false, esiWage: true },
    { code: "SPECIAL", name: "Special Allowance", type: "earning", calculation: "remainder", taxable: true, pfWage: false, esiWage: true },
    { code: "OTHER_ALLOWANCES", name: "Other Allowances", type: "earning", calculation: "fixed", amount: 0, taxable: true, pfWage: false, esiWage: true },
    { code: "BONUS", name: "Bonus / Incentive", type: "earning", calculation: "per_run", taxable: true, pfWage: false, esiWage: false, system: true },
    { code: "PF", name: "Provident Fund", type: "deduction", calculation: "statutory", statutoryKind: "PF", system: true },
    { code: "ESI", name: "ESI", type: "deduction", calculation: "statutory", statutoryKind: "ESI", system: true },
    { code: "PT", name: "Professional Tax", type: "deduction", calculation: "statutory", statutoryKind: "PT", system: true },
    { code: "LWF", name: "Labour Welfare Fund", type: "deduction", calculation: "statutory", statutoryKind: "LWF", system: true },
    { code: "TDS", name: "TDS", type: "deduction", calculation: "per_run", statutoryKind: "TDS", system: true },
    { code: "LOP", name: "Loss of Pay", type: "deduction", calculation: "lop", system: true },
    { code: "OTHER_DEDUCTIONS", name: "Other Deductions", type: "deduction", calculation: "per_run", system: true },
    { code: "EMPLOYER_PF", name: "Employer PF", type: "employer_contribution", calculation: "statutory", statutoryKind: "PF", system: true },
    { code: "EMPLOYER_ESI", name: "Employer ESI", type: "employer_contribution", calculation: "statutory", statutoryKind: "ESI", system: true },
    { code: "EMPLOYER_LWF", name: "Employer LWF", type: "employer_contribution", calculation: "statutory", statutoryKind: "LWF", system: true },
  ].map((item, index) => Object.freeze({ amount: 0, rate: "", taxable: false, pfWage: false, esiWage: false, system: false, statutoryKind: "", active: true, order: (index + 1) * 10, ...item }))
);

const fail = (message, fields) => Object.assign(new Error(message), { statusCode: 400, ...(fields ? { fields } : {}) });

// A new or changed component. existing: the stored one (for an update).
// Returns the values to store; throws 400 with per-field messages.
export const normaliseComponent = (body = {}, existing = null) => {
  const errors = {};
  const values = {};
  const system = Boolean(existing?.system);

  if (body.name !== undefined || !existing) {
    const name = String(body.name ?? "").trim();
    if (!name) errors.name = "Name is required.";
    else if (name.length > 60) errors.name = "Name must not exceed 60 characters.";
    else values.name = name;
  }

  if (!existing) {
    const code = String(body.code ?? "").trim().toUpperCase();
    if (!/^[A-Z][A-Z0-9_]{1,29}$/.test(code)) errors.code = "Code: 2-30 capital letters, digits or _, starting with a letter.";
    else values.code = code;
    if (!COMPONENT_TYPES.includes(body.type) || body.type === "employer_contribution") errors.type = "Choose earning or deduction.";
    else values.type = body.type;
  } else if (body.code !== undefined && String(body.code).trim().toUpperCase() !== existing.code) {
    errors.code = "A component's code can't change.";
  } else if (body.type !== undefined && body.type !== existing.type) {
    errors.type = "A component's type can't change.";
  }

  const type = values.type || existing?.type;
  const calculationSent = body.calculation !== undefined || body.rate !== undefined || body.amount !== undefined;
  if (system && calculationSent && (body.calculation ?? existing.calculation) !== existing.calculation) {
    errors.calculation = "A built-in component's calculation can't change.";
  } else if (!system && (calculationSent || !existing)) {
    const calculation = body.calculation ?? existing?.calculation;
    const allowed = type === "deduction" ? ["fixed", "per_run"] : [...STRUCTURE_CALCULATIONS, "per_run"];
    if (!allowed.includes(calculation)) {
      errors.calculation = type === "deduction" ? "A deduction is a fixed amount or entered per run." : "Choose fixed, % of basic, % of gross, remainder or per run.";
    } else {
      values.calculation = calculation;
      values.rate = "";
      values.amount = 0;
      if (calculation === "percent_of_basic" || calculation === "percent_of_gross") {
        try {
          const rate = String(body.rate ?? existing?.rate ?? "").trim();
          const { num, den } = parseRate(rate, { label: "Rate" });
          if (num <= 0 || num / den > 100) throw fail("Rate must be more than 0 and at most 100.");
          values.rate = rate;
        } catch (error) {
          errors.rate = error.message;
        }
      } else if (calculation === "fixed") {
        try {
          values.amount = toPaise(body.amount ?? (existing ? existing.amount / 100 : 0), { label: "Amount" });
        } catch (error) {
          errors.amount = error.message;
        }
      }
    }
  }

  for (const flag of ["taxable", "pfWage", "esiWage", "active"]) {
    if (body[flag] === undefined) continue;
    if (typeof body[flag] !== "boolean") errors[flag] = "Choose yes or no.";
    else if (system && flag === "active" && body[flag] === false && existing.calculation !== "per_run") errors[flag] = "Statutory and loss-of-pay components can't be switched off.";
    else if (flag !== "active" && type !== "earning" && body[flag]) errors[flag] = "Only earnings count for tax, PF or ESI wages.";
    else values[flag] = body[flag];
  }
  if (!existing) {
    for (const flag of ["taxable", "pfWage", "esiWage"]) if (values[flag] === undefined) values[flag] = type === "earning" && flag === "taxable";
    values.active = values.active ?? true;
  }

  if (Object.keys(errors).length) throw fail("Please correct the component.", errors);
  return values;
};

// What changed, for the history (no salary amounts: components hold
// company-wide rates and fixed amounts, not anyone's salary).
export const componentChanges = (before, values) =>
  Object.entries(values)
    .filter(([key, value]) => JSON.stringify(before?.[key]) !== JSON.stringify(value))
    .map(([field, to]) => ({ field, from: before?.[field] ?? null, to }));

// Components in display order: earnings, deductions, employer.
export const sortComponents = (items) =>
  [...items].sort((a, b) => COMPONENT_TYPES.indexOf(a.type) - COMPONENT_TYPES.indexOf(b.type) || (a.order ?? 0) - (b.order ?? 0) || a.code.localeCompare(b.code));
