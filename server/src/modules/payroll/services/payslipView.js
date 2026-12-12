// What a payslip shows, built only from the run (its snapshot) and the
// entry (its inputs and result): nothing is read from the live employee or
// company records, so a payslip never changes. Pure.
import { formatInr } from "./money.js";
import { SIMPLE_MODE_NOTE, monthLabel } from "./payrollSettingsRules.js";

const ONES = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];

const below100 = (n) => (n < 20 ? ONES[n] : `${TENS[Math.floor(n / 10)]}${n % 10 ? ` ${ONES[n % 10]}` : ""}`);
const below1000 = (n) => [n >= 100 ? `${ONES[Math.floor(n / 100)]} Hundred` : "", below100(n % 100)].filter(Boolean).join(" ");

// Indian numbering: crore, lakh, thousand.
const wholeInWords = (n) => {
  if (n === 0) return "Zero";
  const parts = [];
  const crore = Math.floor(n / 10000000);
  const lakh = Math.floor((n % 10000000) / 100000);
  const thousand = Math.floor((n % 100000) / 1000);
  const rest = n % 1000;
  if (crore) parts.push(`${wholeInWords(crore)} Crore`);
  if (lakh) parts.push(`${below100(lakh)} Lakh`);
  if (thousand) parts.push(`${below100(thousand)} Thousand`);
  if (rest) parts.push(below1000(rest));
  return parts.join(" ");
};

// 4620050 paise -> "Rupees Forty Six Thousand Two Hundred and Fifty Paise Only"
export const amountInWords = (paise) => {
  const sign = paise < 0 ? "Minus " : "";
  const abs = Math.abs(paise);
  const rupees = Math.floor(abs / 100);
  const p = abs % 100;
  return `${sign}Rupees ${wholeInWords(rupees)}${p ? ` and ${below100(p)} Paise` : ""} Only`;
};

const dash = (value) => (value === null || value === undefined || value === "" ? "-" : String(value));

// Simple mode (the run's snapshot): a "Salary slip" that says plainly no
// statutory deductions are applied, with no UAN or ESIC rows, the days
// that decide the pay, and no ₹0 structure lines.
export const payslipView = (run, entry) => {
  const snap = entry.employeeSnapshot || {};
  const result = entry.result || {};
  const days = result.days || {};
  const company = run.snapshot?.company || {};
  const simple = (run.snapshot?.settings?.mode || result.mode) === "simple";
  const employee = [
    ["Employee name", dash(snap.name)],
    ["Employee ID", dash(snap.employeeId)],
    ["Designation", dash(snap.designation)],
    ["Department", dash(snap.department)],
    ["Location", dash([snap.location, snap.state].filter(Boolean).join(", "))],
    ["Date of joining", dash(snap.joiningDate)],
    ...(simple ? [] : [["UAN", dash(snap.uan)], ["ESIC number", dash(snap.esiApplicable ? snap.esicNumber : "")]]),
    ["Bank", dash([snap.bank?.bankName, snap.bank?.accountLast4 ? `A/c ending ${snap.bank.accountLast4}` : ""].filter(Boolean).join(", "))],
  ];
  if (simple) {
    return {
      final: Boolean(entry.published),
      simple: true,
      title: `Salary slip for ${monthLabel(run.month)}`,
      note: `${SIMPLE_MODE_NOTE}.`,
      month: run.month,
      company: { name: company.legalName || company.name || "", address: company.address || "" },
      employee,
      days: [
        ["Days in month", dash(days.monthDays)],
        ["Days employed", dash(days.employed)],
        ["Unpaid leave days", dash(days.lop)],
        ["Days paid", dash(days.paid)],
      ],
      earnings: (result.earnings || []).filter((e) => !(e.kind === "structure" && e.amount === 0)).map((e) => [e.name, formatInr(e.amount)]),
      deductions: (result.deductions || []).map((d) => [d.name, formatInr(d.amount)]),
      gross: formatInr(result.gross ?? 0),
      totalDeductions: formatInr(result.totalDeductions ?? 0),
      net: formatInr(result.net ?? 0),
      netInWords: amountInWords(result.net ?? 0),
      paymentDate: dash(run.paymentDate),
      footer: entry.published ? "This is a computer-generated salary slip and needs no signature." : "NOT FINAL: this payroll run is not locked yet. Amounts may change.",
    };
  }
  return {
    final: Boolean(entry.published),
    simple: false,
    title: `Payslip for ${monthLabel(run.month)}`,
    month: run.month,
    company: { name: company.legalName || company.name || "", address: company.address || "" },
    employee,
    days: [
      ["Working days", dash(days.working)],
      ["Paid days", dash(days.paid)],
      ["Leave days", dash(days.leave)],
      ["LOP days", dash(days.lop)],
    ],
    earnings: (result.earnings || []).map((e) => [e.name, formatInr(e.amount)]),
    deductions: (result.deductions || []).map((d) => [d.name, formatInr(d.amount)]),
    gross: formatInr(result.gross ?? 0),
    totalDeductions: formatInr(result.totalDeductions ?? 0),
    net: formatInr(result.net ?? 0),
    netInWords: amountInWords(result.net ?? 0),
    paymentDate: dash(run.paymentDate),
    footer: entry.published ? "This is a computer-generated payslip and needs no signature." : "NOT FINAL: this payroll run is not locked yet. Amounts may change.",
  };
};

export const payslipFileName = (run, entry) => `payslip-${run.month}-${String(entry.employeeSnapshot?.employeeId || entry._id).replace(/[^A-Za-z0-9_-]/g, "")}.pdf`;
