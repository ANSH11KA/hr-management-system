// Formatting for the payroll pages. Amounts from the server are paise.

const inr = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const money = (paise) => (paise === null || paise === undefined ? "—" : inr.format(Number(paise) / 100));

// Paise -> a rupee string for an input ("1600.00" -> "1600").
export const rupeesInput = (paise) => {
  if (paise === null || paise === undefined || paise === "") return "";
  const value = Number(paise) / 100;
  return Number.isInteger(value) ? String(value) : value.toFixed(2);
};

// Rupees typed in an input -> whole paise, or null when not a number.
export const toPaise = (rupees) => {
  const text = String(rupees ?? "").trim();
  if (!/^-?\d+(\.\d{1,2})?$/.test(text)) return null;
  const [whole, fraction = ""] = text.replace("-", "").split(".");
  const paise = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  return text.startsWith("-") ? -paise : paise;
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const monthLabel = (month) => (month ? `${MONTHS[Number(month.slice(5, 7)) - 1]} ${month.slice(0, 4)}` : "");

// "YYYY-MM" of the previous month in IST (the usual month to run).
export const previousMonth = () => {
  const now = new Date(Date.now() + 5.5 * 3600000);
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
  return d.toISOString().slice(0, 7);
};

export const currentMonth = () => new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 7);

export const dateTime = (value) =>
  value ? new Date(value).toLocaleString("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" }) : "";

export const RUN_STATUS = {
  draft: { label: "Draft", tone: "bg-slate-100 text-slate-700" },
  calculated: { label: "Calculated", tone: "bg-blue-50 text-blue-700" },
  under_review: { label: "Under review", tone: "bg-amber-50 text-amber-700" },
  approved: { label: "Approved", tone: "bg-green-50 text-green-700" },
  locked: { label: "Locked", tone: "bg-indigo-50 text-indigo-700" },
};

export const CALCULATIONS = {
  fixed: "Fixed amount",
  percent_of_basic: "% of Basic",
  percent_of_gross: "% of Gross",
  remainder: "Remainder",
  per_run: "Entered per run",
  statutory: "Statutory rule",
  lop: "Loss of pay",
};

export const ONE_OFF_KINDS = [
  ["adjustment", "Adjustment (+ or −)"],
  ["bonus", "Bonus / Incentive"],
  ["reimbursement", "Reimbursement"],
  ["other_deduction", "Other deduction"],
];

export const ASSIGNMENT_REASONS = {
  joining: "Joining",
  initial: "Initial (existing employee)",
  revision: "Revision",
  promotion: "Promotion",
  correction: "Correction",
};

export const has = (user, ...codes) => Array.isArray(user?.permissions) && codes.some((code) => user.permissions.includes(code));

// Payroll modes (company payroll settings).
export const MODE_LABELS = Object.freeze({ simple: "Simple payroll", statutory: "Statutory payroll" });
export const SIMPLE_MODE_NOTE = "No statutory deductions (PF, ESI, professional tax, TDS) are applied";
export const isSimpleRun = (run) => run?.snapshot?.settings?.mode === "simple";

const SETTING_LABELS = { mode: "Payroll mode", deductAbsences: "Deduct absences", prorationBasis: "Proration basis", rounding: "Rounding", paymentDay: "Pay day" };
const settingValue = (field, value) => {
  if (field === "mode") return MODE_LABELS[value] || String(value);
  if (field === "deductAbsences") return value ? "on" : "off";
  if (value && typeof value === "object") return [value.mode, value.step === 100 ? "to the rupee" : value.step === 1 ? "to the paisa" : value.step].filter(Boolean).join(", ");
  return String(value);
};
// A history change: "Payroll mode: Statutory payroll → Simple payroll"
export const settingChangeText = (c) => `${SETTING_LABELS[c.field] || c.field}: ${settingValue(c.field, c.from)} → ${settingValue(c.field, c.to)}`;

// Monthly salary entry (simple mode): ₹30,000 a month is saved as an
// annual CTC of ₹3,60,000, which divides back exactly.
export const annualFromMonthly = (monthly) => {
  const text = String(monthly ?? "").trim();
  if (!/^\d+(\.\d{1,2})?$/.test(text)) return null;
  const value = Number(text);
  return value > 0 ? Math.round(value * 12 * 100) / 100 : null;
};

// Payroll > Salaries with nobody to list: say why. Counts only.
// rows: the company's active employees; withoutCompany: active employees
// with no company (undefined from an older API: no extra line).
export const SET_COMPANY_HINT = "Set the company on each employee's record: Employees, Employee Transfers, Correct a mistake.";
export const salariesEmptyText = ({ rows = 0, searching = false, withoutCompany } = {}) => {
  if (rows > 0 && searching) return { title: "No employee matches the search.", lines: [] };
  const lines = ["This company has no active employees."];
  const n = Number(withoutCompany) || 0;
  if (n > 0) {
    lines.push(`${n} active employee${n === 1 ? " has" : "s have"} no company at all, so ${n === 1 ? "it is" : "they are"} on no company's salary list.`);
    lines.push(SET_COMPANY_HINT);
  }
  return { title: "No employees.", lines };
};
