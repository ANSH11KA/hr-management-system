// Company payroll settings. Pure.
//
//   prorationBasis  how a month's salary is divided for paid days:
//                   "calendar" (the month's days), "26" or "30" (fixed)
//   rounding        how each computed line is rounded: { mode, step }
//                   (money.js); default nearest rupee
//   paymentDay      the day of the following month salaries are paid
//                   (1-28; shown on payslips)
//   mode            "statutory" (PF, ESI, PT, LWF and TDS as their rules
//                   say) or "simple": a fixed monthly salary less unpaid
//                   leave, with no statutory deductions at all, calendar
//                   days and whole rupees whatever the two settings above
//                   say. Changed only on purpose; recorded in the history.
//   deductAbsences  whether working days with no attendance and no
//                   approved leave (and the missing half of a half day)
//                   are deducted as loss of pay. Off unless switched on,
//                   in either mode.
//
// Statutory rounding (e.g. ESI up to the next rupee) belongs to the
// statutory rule sets, not here.
import { ROUNDING_MODES } from "./money.js";

export const PRORATION_BASES = Object.freeze(["calendar", "26", "30"]);
export const ROUNDING_STEPS = Object.freeze([1, 100]);
export const PAYROLL_MODES = Object.freeze(["statutory", "simple"]);
export const SIMPLE_MODE_NOTE = "No statutory deductions (PF, ESI, professional tax, TDS) are applied";

export const DEFAULT_PAYROLL_SETTINGS = Object.freeze({
  prorationBasis: "calendar",
  rounding: Object.freeze({ mode: "half_up", step: 100 }),
  paymentDay: 1,
  mode: "statutory",
  deductAbsences: false,
});

// What a run uses: simple mode always divides by the month's calendar days
// and rounds to the whole rupee.
export const runSettingsOf = (settings) =>
  settings.mode === "simple" ? { ...settings, prorationBasis: "calendar", rounding: { mode: "half_up", step: 100 } } : { ...settings };

// The days a month's salary is divided by. month: "YYYY-MM".
export const basisDays = (basis, month) => {
  if (basis === "26") return 26;
  if (basis === "30") return 30;
  const [year, m] = month.split("-").map(Number);
  return new Date(Date.UTC(year, m, 0)).getUTCDate();
};

// Settings sent by a client, checked; only the fields sent.
export const normalisePayrollSettings = (body = {}) => {
  const errors = {};
  const values = {};
  if (body.prorationBasis !== undefined) {
    const basis = String(body.prorationBasis);
    if (!PRORATION_BASES.includes(basis)) errors.prorationBasis = "Choose calendar days, 26 or 30.";
    else values.prorationBasis = basis;
  }
  if (body.rounding !== undefined) {
    const { mode, step } = body.rounding || {};
    if (!ROUNDING_MODES.includes(mode)) errors.rounding = `Rounding must be one of: ${ROUNDING_MODES.join(", ")}.`;
    else if (!ROUNDING_STEPS.includes(Number(step))) errors.rounding = "Round to the paisa (1) or the rupee (100).";
    else if (mode === "none" && Number(step) !== 1) errors.rounding = "No rounding means to the paisa (step 1).";
    else values.rounding = { mode, step: Number(step) };
  }
  if (body.paymentDay !== undefined) {
    const day = Number(body.paymentDay);
    if (!Number.isInteger(day) || day < 1 || day > 28) errors.paymentDay = "Pay day must be from 1 to 28.";
    else values.paymentDay = day;
  }
  if (body.mode !== undefined) {
    if (!PAYROLL_MODES.includes(body.mode)) errors.mode = "Choose simple or statutory payroll.";
    else values.mode = body.mode;
  }
  if (body.deductAbsences !== undefined) {
    if (typeof body.deductAbsences !== "boolean") errors.deductAbsences = "Choose yes or no.";
    else values.deductAbsences = body.deductAbsences;
  }
  return { errors, values };
};

// Stored settings with defaults for anything not set.
export const effectiveSettings = (stored = {}) => ({
  prorationBasis: stored?.prorationBasis || DEFAULT_PAYROLL_SETTINGS.prorationBasis,
  rounding: stored?.rounding?.mode ? { mode: stored.rounding.mode, step: stored.rounding.step } : { ...DEFAULT_PAYROLL_SETTINGS.rounding },
  paymentDay: stored?.paymentDay || DEFAULT_PAYROLL_SETTINGS.paymentDay,
  mode: PAYROLL_MODES.includes(stored?.mode) ? stored.mode : DEFAULT_PAYROLL_SETTINGS.mode,
  deductAbsences: stored?.deductAbsences === true,
});

// What changed, for the history (settings aren't salary amounts, so they
// are recorded as values).
export const settingsChanges = (before, after) =>
  Object.keys(after)
    .filter((key) => JSON.stringify(before[key]) !== JSON.stringify(after[key]))
    .map((key) => ({ field: key, from: before[key], to: after[key] }));

const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
// "2026-11" -> "Nov 2026"
export const monthLabel = (month) => `${MONTH_NAMES[Number(month.slice(5, 7)) - 1]} ${month.slice(0, 4)}`;
