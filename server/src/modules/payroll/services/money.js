// Money for payroll. Pure.
//
// Amounts are integers in paise (₹1 = 100 paise); never floats. Rates are
// decimal strings ("12", "0.75", "3.25") read exactly as integer fractions,
// so 0.75% of ₹21,000 is computed as 2100000 * 75 / 10000, not with
// floating point. Every division names its rounding.
//
// Rounding modes (to the nearest unit of `step` paise: 1 = paisa,
// 100 = rupee):
//   half_up  nearest, halves away from zero (₹0.50 -> ₹1)
//   up       towards +infinity (ESI rounds up to the next rupee)
//   down     towards zero
//   none     no rounding beyond the paisa (only valid with step 1)

const fail = (message) => Object.assign(new Error(message), { statusCode: 400 });

export const ROUNDING_MODES = Object.freeze(["half_up", "up", "down", "none"]);

const assertInt = (value, label = "Amount") => {
  if (!Number.isSafeInteger(value)) throw new Error(`${label} must be a whole number of paise (got ${value}).`);
  return value;
};

// "1234.5" / 1234.5 / "₹1,234.50" -> 123450. At most 2 decimals; exact.
export const toPaise = (value, { label = "Amount", allowNegative = false } = {}) => {
  if (value === null || value === undefined || value === "") throw fail(`${label} is required.`);
  const textValue = typeof value === "number" ? (Number.isFinite(value) ? value.toFixed(10).replace(/0+$/, "").replace(/\.$/, "") : "") : String(value);
  const cleaned = textValue.replace(/[₹,\s]/g, "");
  const match = /^(-)?(\d+)(?:\.(\d{1,2})0*)?$/.exec(cleaned);
  if (!match) throw fail(`${label} must be an amount with at most 2 decimals.`);
  const paise = Number(match[2]) * 100 + Number((match[3] || "").padEnd(2, "0"));
  if (!Number.isSafeInteger(paise)) throw fail(`${label} is too large.`);
  if (match[1] && paise !== 0 && !allowNegative) throw fail(`${label} can't be negative.`);
  return match[1] ? -paise : paise;
};

// 123450 -> "1234.50"
export const paiseToRupees = (paise) => {
  assertInt(paise);
  const sign = paise < 0 ? "-" : "";
  const abs = Math.abs(paise);
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, "0")}`;
};

// 123450 -> "₹1,234.50" (Indian grouping)
export const formatInr = (paise) => {
  const [whole, fraction] = paiseToRupees(Math.abs(paise)).split(".");
  const last3 = whole.slice(-3);
  const rest = whole.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ",");
  return `${paise < 0 ? "-" : ""}₹${rest ? `${rest},` : ""}${last3}.${fraction}`;
};

// For logs: never the amount.
export const maskAmount = () => "₹•••";

// A decimal rate as an exact fraction: "0.75" -> { num: 75, den: 100 }.
export const parseRate = (rate, { label = "Rate" } = {}) => {
  const textValue = typeof rate === "number" ? String(rate) : String(rate ?? "").trim();
  const match = /^(\d+)(?:\.(\d{1,6}))?$/.exec(textValue);
  if (!match) throw fail(`${label} must be a number with at most 6 decimals.`);
  const decimals = (match[2] || "").length;
  return { num: Number(`${match[1]}${match[2] || ""}`), den: 10 ** decimals };
};

// Integer division with a rounding mode, to the nearest paisa.
export const divRound = (numerator, denominator, mode = "half_up") => {
  assertInt(numerator, "Numerator");
  assertInt(denominator, "Denominator");
  if (denominator <= 0) throw new Error("Denominator must be positive.");
  const sign = numerator < 0 ? -1 : 1;
  const abs = Math.abs(numerator);
  const q = Math.floor(abs / denominator);
  const r = abs % denominator;
  if (r === 0) return sign * q;
  if (mode === "down" || mode === "none") return sign * q;
  if (mode === "up") return sign > 0 ? q + 1 : -q; // towards +infinity
  if (mode === "half_up") return sign * (2 * r >= denominator ? q + 1 : q);
  throw new Error(`Unknown rounding mode: ${mode}`);
};

// Rounds an amount to a step (100 = whole rupees).
export const roundTo = (paise, { mode = "half_up", step = 100 } = {}) => {
  assertInt(paise);
  if (mode === "none" || step === 1) return paise;
  return divRound(paise, step, mode) * step;
};

// rate% of an amount: percentOf(2100000, "0.75") = 15750 (₹157.50).
export const percentOf = (paise, rate, mode = "half_up") => {
  const { num, den } = parseRate(rate);
  return divRound(assertInt(paise) * num, den * 100, mode);
};

// rate% of an amount rounded once, straight to the step: no double
// rounding (157.495 at half_up to the rupee is 157, not 158).
export const percentRounded = (paise, rate, { mode = "half_up", step = 100 } = {}) => {
  const { num, den } = parseRate(rate);
  const unit = mode === "none" ? 1 : step;
  return divRound(assertInt(paise) * num, den * 100 * unit, mode === "none" ? "half_up" : mode) * unit;
};

// amount × part / whole (proration by paid days).
export const prorate = (paise, part, whole, mode = "half_up") => {
  if (!Number.isInteger(part) && !Number.isInteger(part * 2)) throw new Error("Paid days must be whole or half days.");
  if (part < 0 || whole <= 0) throw new Error("Paid days can't be negative and the basis must be positive.");
  // Half days: work in halves so everything stays an integer.
  return divRound(assertInt(paise) * Math.round(part * 2), Math.round(whole * 2), mode);
};

// amount × part / whole, rounded once straight to the step (paid days).
export const prorateRounded = (paise, part, whole, { mode = "half_up", step = 100 } = {}) => {
  if (!Number.isInteger(part * 2) || part < 0 || whole <= 0) throw new Error("Paid days must be whole or half days, and the basis positive.");
  const unit = mode === "none" ? 1 : step;
  return divRound(assertInt(paise) * Math.round(part * 2), Math.round(whole * 2) * unit, mode === "none" ? "half_up" : mode) * unit;
};

export const sum = (amounts) => amounts.reduce((total, value) => total + assertInt(value), 0);
