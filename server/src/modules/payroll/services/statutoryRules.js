// Statutory rule sets: PF, ESI, Professional Tax and LWF (per state), TDS.
// Pure: validation, the seed, which rule is in force, and the statutory
// arithmetic. No number in this file is used by a calculation unless it
// comes from a rule set: the seed is only the starting data, stored as
// "Not verified" until someone checks it against the official source.
//
// Money in rule sets is in paise; rates are decimal strings.
//
//   PF   { employeeRate, employerRate, epsRate, wageCeiling, epsWageCeiling,
//          contributionOnCeiling, rounding }
//        employee and employer shares are rate% of the PF wage, limited to
//        wageCeiling when contributionOnCeiling; the employer share is split
//        into EPS (epsRate% of the wage up to epsWageCeiling) and EPF (the rest).
//   ESI  { employeeRate, employerRate, wageLimit, rounding }
//        applies while the monthly ESI wage (full-month rate) is at most
//        wageLimit; contributions on the ESI wage earned.
//   PT   { slabs: [{ min, max|null, amount, gender: any|female|male,
//          monthAmounts: { "2": amount } }] }   (per state; monthly gross)
//   LWF  { employeeAmount, employerAmount, months: [6, 12], wageMax|null } (per state)
//   TDS  { slabs: [{ upto|null, rate }], standardDeduction, rebateLimit,
//          cessRate }   only for the labelled estimate; TDS itself is entered.
import { ROUNDING_MODES, divRound, parseRate, percentRounded, toPaise } from "./money.js";

export const RULE_KINDS = Object.freeze(["PF", "ESI", "PT", "LWF", "TDS"]);
export const STATE_KINDS = Object.freeze(["PT", "LWF"]);
export const RULE_STATUSES = Object.freeze(["not_verified", "verified"]);
export const KIND_LABELS = Object.freeze({ PF: "Provident Fund", ESI: "ESI", PT: "Professional Tax", LWF: "Labour Welfare Fund", TDS: "TDS (estimate only)" });

const fail = (message, fields) => Object.assign(new Error(message), { statusCode: 400, ...(fields ? { fields } : {}) });

// "Tamil Nadu", " tamil  nadu " -> "tamilnadu"
export const stateKey = (state) => String(state || "").toLowerCase().replace(/[^a-z]/g, "");

// ---------------------------------------------------------------- params

const rateField = (errors, key, value, { max = 100 } = {}) => {
  try {
    const { num, den } = parseRate(value, { label: key });
    if (num / den > max) throw fail(`${key} must be at most ${max}.`);
    return String(value).trim();
  } catch (error) {
    errors[key] = error.message.replace(/^Rate/, key);
    return undefined;
  }
};

// Money in params is sent in paise by the client.
const paiseField = (errors, key, value, { nullable = false } = {}) => {
  if (nullable && (value === null || value === undefined || value === "")) return null;
  if (!Number.isSafeInteger(value) || value < 0) {
    errors[key] = `${key} must be a whole, non-negative number of paise.`;
    return undefined;
  }
  return value;
};

const roundingField = (errors, value, fallback) => {
  const rounding = value ?? fallback;
  if (!rounding || !ROUNDING_MODES.includes(rounding.mode) || ![1, 100].includes(Number(rounding.step))) {
    errors.rounding = "Rounding: a mode (half_up, up, down, none) and a step (1 or 100).";
    return undefined;
  }
  return { mode: rounding.mode, step: Number(rounding.step) };
};

const MONTHS = new Set(["1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12"]);

export const normaliseParams = (kind, params = {}) => {
  const errors = {};
  let out;
  if (!params || typeof params !== "object") throw fail("Rule parameters are required.");
  if (kind === "PF") {
    out = {
      employeeRate: rateField(errors, "employeeRate", params.employeeRate),
      employerRate: rateField(errors, "employerRate", params.employerRate),
      epsRate: rateField(errors, "epsRate", params.epsRate),
      wageCeiling: paiseField(errors, "wageCeiling", params.wageCeiling),
      epsWageCeiling: paiseField(errors, "epsWageCeiling", params.epsWageCeiling),
      contributionOnCeiling: params.contributionOnCeiling !== false,
      rounding: roundingField(errors, params.rounding, { mode: "half_up", step: 100 }),
    };
    if (!errors.epsRate && !errors.employerRate && Number(out.epsRate) > Number(out.employerRate)) errors.epsRate = "EPS can't be more than the employer rate.";
  } else if (kind === "ESI") {
    out = {
      employeeRate: rateField(errors, "employeeRate", params.employeeRate),
      employerRate: rateField(errors, "employerRate", params.employerRate),
      wageLimit: paiseField(errors, "wageLimit", params.wageLimit),
      rounding: roundingField(errors, params.rounding, { mode: "up", step: 100 }),
    };
  } else if (kind === "PT") {
    const slabs = Array.isArray(params.slabs) ? params.slabs : [];
    if (!slabs.length) errors.slabs = "Add at least one slab.";
    out = {
      slabs: slabs.map((slab, index) => {
        const e = {};
        const row = {
          min: paiseField(e, "min", slab?.min),
          max: paiseField(e, "max", slab?.max, { nullable: true }),
          amount: paiseField(e, "amount", slab?.amount),
          gender: ["any", "female", "male"].includes(slab?.gender || "any") ? slab?.gender || "any" : (e.gender = "Gender: any, female or male."),
          monthAmounts: {},
        };
        for (const [month, amount] of Object.entries(slab?.monthAmounts || {})) {
          if (!MONTHS.has(String(month))) e.monthAmounts = "Month overrides are for months 1-12.";
          else row.monthAmounts[String(month)] = paiseField(e, "monthAmounts", amount);
        }
        if (row.max !== null && row.max !== undefined && row.min !== undefined && row.max < row.min) e.max = "max must not be below min.";
        for (const [key, message] of Object.entries(e)) errors[`slabs.${index}.${key}`] = message;
        return row;
      }),
    };
    // Slabs of one gender must not overlap.
    for (const gender of ["any", "female", "male"]) {
      const rows = out.slabs.filter((s) => s.gender === gender && Number.isInteger(s.min)).sort((a, b) => a.min - b.min);
      for (let i = 1; i < rows.length; i += 1) {
        if (rows[i - 1].max === null || rows[i - 1].max >= rows[i].min) errors.slabs = `Slabs for ${gender} overlap.`;
      }
    }
  } else if (kind === "LWF") {
    const months = Array.isArray(params.months) ? [...new Set(params.months.map(Number))].sort((a, b) => a - b) : [];
    if (!months.length || months.some((m) => !Number.isInteger(m) || m < 1 || m > 12)) errors.months = "Choose the months it is deducted in (1-12).";
    out = {
      employeeAmount: paiseField(errors, "employeeAmount", params.employeeAmount),
      employerAmount: paiseField(errors, "employerAmount", params.employerAmount),
      months,
      wageMax: paiseField(errors, "wageMax", params.wageMax, { nullable: true }),
    };
  } else if (kind === "TDS") {
    const slabs = Array.isArray(params.slabs) ? params.slabs : [];
    if (!slabs.length) errors.slabs = "Add at least one slab.";
    out = {
      slabs: slabs.map((slab, index) => {
        const e = {};
        const row = { upto: paiseField(e, "upto", slab?.upto, { nullable: true }), rate: rateField(e, "rate", slab?.rate) };
        for (const [key, message] of Object.entries(e)) errors[`slabs.${index}.${key}`] = message;
        return row;
      }),
      standardDeduction: paiseField(errors, "standardDeduction", params.standardDeduction),
      rebateLimit: paiseField(errors, "rebateLimit", params.rebateLimit),
      cessRate: rateField(errors, "cessRate", params.cessRate),
    };
    if (out.slabs.slice(0, -1).some((s) => s.upto === null)) errors.slabs = "Only the last slab can be open-ended.";
    if (out.slabs.at(-1) && out.slabs.at(-1).upto !== null) errors.slabs = "The last slab must be open-ended (no upper limit).";
  } else {
    throw fail(`Kind must be one of: ${RULE_KINDS.join(", ")}.`);
  }
  if (Object.keys(errors).length) throw fail("Please correct the rule.", errors);
  return out;
};

// A new rule version (or an edit). Returns { kind, state, effectiveFrom, params, source }.
export const normaliseRule = (body = {}, existing = null) => {
  const kind = existing ? existing.kind : body.kind;
  if (!RULE_KINDS.includes(kind)) throw fail(`Kind must be one of: ${RULE_KINDS.join(", ")}.`, { kind: "Choose a kind." });
  const errors = {};
  let state = existing ? existing.state : String(body.state || "").trim();
  if (STATE_KINDS.includes(kind) && !state) errors.state = "Choose the state this rule is for.";
  if (!STATE_KINDS.includes(kind)) state = "";
  const effectiveFrom = body.effectiveFrom ?? existing?.effectiveFrom;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(effectiveFrom || "")) || Number.isNaN(Date.parse(`${effectiveFrom}T00:00:00Z`))) errors.effectiveFrom = "Effective from must be a date (YYYY-MM-DD).";
  const source = String(body.source ?? existing?.source ?? "").trim();
  if (!source) errors.source = "Say where these values come from (notification, circular or URL).";
  else if (source.length > 500) errors.source = "Source must not exceed 500 characters.";
  let params;
  try {
    params = normaliseParams(kind, body.params ?? existing?.params);
  } catch (error) {
    Object.assign(errors, error.fields ? Object.fromEntries(Object.entries(error.fields).map(([k, v]) => [`params.${k}`, v])) : { params: error.message });
  }
  if (Object.keys(errors).length) throw fail("Please correct the rule.", errors);
  return { kind, state, stateKey: stateKey(state), effectiveFrom, params, source };
};

// ---------------------------------------------------------------- in force

// The rule in force on a date: the latest effectiveFrom on or before it.
export const ruleInForce = (rules, { kind, state = "", date }) => {
  const key = stateKey(state);
  return (
    rules
      .filter((r) => r.kind === kind && (!STATE_KINDS.includes(kind) || r.stateKey === key) && r.effectiveFrom <= date && !r.retired)
      .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom))[0] || null
  );
};

// A payroll month uses the rules in force on its last day.
export const monthEnd = (month) => {
  const [year, m] = month.split("-").map(Number);
  return `${month}-${String(new Date(Date.UTC(year, m, 0)).getUTCDate()).padStart(2, "0")}`;
};

export const verificationLabel = (rule) =>
  rule.status === "verified" ? `Verified by ${rule.verifiedBy?.name || "someone"} on ${new Date(rule.verifiedAt).toISOString().slice(0, 10)}` : "Not verified";

// ---------------------------------------------------------------- arithmetic

// PF for a month. pfWage: the PF wage earned (paise).
export const pfFor = (pfWage, params) => {
  const base = params.contributionOnCeiling ? Math.min(pfWage, params.wageCeiling) : pfWage;
  const employee = percentRounded(base, params.employeeRate, params.rounding);
  const employer = percentRounded(base, params.employerRate, params.rounding);
  const eps = Math.min(employer, percentRounded(Math.min(pfWage, params.epsWageCeiling), params.epsRate, params.rounding));
  return { wage: pfWage, base, epsWage: Math.min(pfWage, params.epsWageCeiling), employee, employer, eps, epf: employer - eps };
};

// ESI for a month, or null when the wage is above the limit.
// rateWage: the full-month ESI wage (decides coverage); earnedWage: this
// month's ESI wage (contributions are on it).
export const esiFor = (rateWage, earnedWage, params) => {
  if (rateWage > params.wageLimit) return null;
  return {
    wage: earnedWage,
    employee: percentRounded(earnedWage, params.employeeRate, params.rounding),
    employer: percentRounded(earnedWage, params.employerRate, params.rounding),
  };
};

// Professional tax for a month's gross. gender: "female" / "male" / other.
export const ptFor = (gross, month, gender, params) => {
  const g = ["female", "male"].includes(String(gender || "").toLowerCase()) ? String(gender).toLowerCase() : "any";
  const own = params.slabs.filter((s) => s.gender === g);
  const slabs = own.length ? own : params.slabs.filter((s) => s.gender === "any");
  const slab = slabs.find((s) => gross >= s.min && (s.max === null || gross <= s.max));
  if (!slab) return 0;
  const monthNo = String(Number(month.slice(5, 7)));
  return slab.monthAmounts?.[monthNo] ?? slab.amount;
};

// LWF for a month (only in its deduction months).
export const lwfFor = (gross, month, params) => {
  const due = params.months.includes(Number(month.slice(5, 7))) && (params.wageMax === null || gross <= params.wageMax);
  return due ? { employee: params.employeeAmount, employer: params.employerAmount } : { employee: 0, employer: 0 };
};

// The labelled TDS estimate for a month: tax on the projected annual
// taxable salary, divided by 12. Not used unless HR copies it in.
export const tdsEstimate = (annualTaxable, params) => {
  const taxable = Math.max(0, annualTaxable - params.standardDeduction);
  let tax = 0;
  let lower = 0;
  for (const slab of params.slabs) {
    const upper = slab.upto === null ? Infinity : slab.upto;
    if (taxable > lower) tax += divRound((Math.min(taxable, upper) - lower) * parseRate(slab.rate).num, parseRate(slab.rate).den * 100, "half_up");
    lower = upper;
  }
  if (taxable <= params.rebateLimit) tax = 0;
  const withCess = tax + divRound(tax * parseRate(params.cessRate).num, parseRate(params.cessRate).den * 100, "half_up");
  return { annualTaxable: taxable, annualTax: withCess, monthly: divRound(withCess, 1200, "up") * 100 };
};

// ---------------------------------------------------------------- the seed

const R = (rupees) => toPaise(String(rupees));
const SEED_SOURCE = "Commonly published value, seeded by the HRMS. Check against the official notification before verifying.";
const slab = (min, max, amount, extra = {}) => ({ min: R(min), max: max === null ? null : R(max), amount: R(amount), gender: "any", monthAmounts: {}, ...extra });

export const SEED_RULES = Object.freeze([
  {
    kind: "PF",
    state: "",
    effectiveFrom: "2025-04-01",
    params: { employeeRate: "12", employerRate: "12", epsRate: "8.33", wageCeiling: R(15000), epsWageCeiling: R(15000), contributionOnCeiling: true, rounding: { mode: "half_up", step: 100 } },
  },
  { kind: "ESI", state: "", effectiveFrom: "2025-04-01", params: { employeeRate: "0.75", employerRate: "3.25", wageLimit: R(21000), rounding: { mode: "up", step: 100 } } },
  {
    kind: "PT",
    state: "Maharashtra",
    effectiveFrom: "2025-04-01",
    params: {
      slabs: [
        slab(0, 7500, 0, { gender: "male" }),
        slab(7500.01, 10000, 175, { gender: "male" }),
        slab(10000.01, null, 200, { gender: "male", monthAmounts: { 2: R(300) } }),
        slab(0, 25000, 0, { gender: "female" }),
        slab(25000.01, null, 200, { gender: "female", monthAmounts: { 2: R(300) } }),
        slab(0, 7500, 0),
        slab(7500.01, 10000, 175),
        slab(10000.01, null, 200, { monthAmounts: { 2: R(300) } }),
      ],
    },
  },
  { kind: "PT", state: "Karnataka", effectiveFrom: "2025-04-01", params: { slabs: [slab(0, 24999.99, 0), slab(25000, null, 200, { monthAmounts: { 2: R(300) } })] } },
  { kind: "PT", state: "West Bengal", effectiveFrom: "2025-04-01", params: { slabs: [slab(0, 10000, 0), slab(10000.01, 15000, 110), slab(15000.01, 25000, 130), slab(25000.01, 40000, 150), slab(40000.01, null, 200)] } },
  { kind: "PT", state: "Telangana", effectiveFrom: "2025-04-01", params: { slabs: [slab(0, 15000, 0), slab(15000.01, 20000, 150), slab(20000.01, null, 200)] } },
  { kind: "PT", state: "Andhra Pradesh", effectiveFrom: "2025-04-01", params: { slabs: [slab(0, 15000, 0), slab(15000.01, 20000, 150), slab(20000.01, null, 200)] } },
  { kind: "PT", state: "Gujarat", effectiveFrom: "2025-04-01", params: { slabs: [slab(0, 11999.99, 0), slab(12000, null, 200)] } },
  { kind: "LWF", state: "Maharashtra", effectiveFrom: "2025-04-01", params: { employeeAmount: R(25), employerAmount: R(75), months: [6, 12], wageMax: null } },
  { kind: "LWF", state: "Karnataka", effectiveFrom: "2025-04-01", params: { employeeAmount: R(50), employerAmount: R(100), months: [12], wageMax: null } },
  { kind: "LWF", state: "West Bengal", effectiveFrom: "2025-04-01", params: { employeeAmount: R(3), employerAmount: R(15), months: [6, 12], wageMax: null } },
  { kind: "LWF", state: "Gujarat", effectiveFrom: "2025-04-01", params: { employeeAmount: R(6), employerAmount: R(12), months: [6, 12], wageMax: null } },
  { kind: "LWF", state: "Telangana", effectiveFrom: "2025-04-01", params: { employeeAmount: R(2), employerAmount: R(5), months: [12], wageMax: null } },
  {
    kind: "TDS",
    state: "",
    effectiveFrom: "2025-04-01",
    params: {
      slabs: [
        { upto: R(400000), rate: "0" },
        { upto: R(800000), rate: "5" },
        { upto: R(1200000), rate: "10" },
        { upto: R(1600000), rate: "15" },
        { upto: R(2000000), rate: "20" },
        { upto: R(2400000), rate: "25" },
        { upto: null, rate: "30" },
      ],
      standardDeduction: R(75000),
      rebateLimit: R(1200000),
      cessRate: "4",
    },
  },
].map((rule) => Object.freeze({ ...rule, stateKey: stateKey(rule.state), source: SEED_SOURCE })));
