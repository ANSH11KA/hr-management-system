// Payroll reports from a run's entries: the register, the statutory
// summary (PF, ESI, PT, LWF) and the bank transfer list. Pure: amounts in
// paise in, rupees (numbers with two decimals) out in the CSVs.
import { paiseToRupees, sum } from "./money.js";
import { monthLabel } from "./payrollSettingsRules.js";

export const rupees = (paise) => Number(paiseToRupees(paise ?? 0));

const lineMap = (lines = []) => new Map(lines.map((line) => [line.code, line]));

// Codes in the order they first appear across the entries.
const codesOf = (entries, key) => {
  const codes = new Map();
  for (const entry of entries) for (const line of entry.result?.[key] || []) if (!codes.has(line.code)) codes.set(line.code, line.name);
  return [...codes];
};

const flagsOf = (entry) => [...(entry.result?.flags || [])].map((f) => (typeof f === "string" ? f : f.code)).join(" ");

// ---------------------------------------------------------------- register

export const registerTable = (entries) => {
  const earnings = codesOf(entries, "earnings");
  const deductions = codesOf(entries, "deductions");
  const employer = codesOf(entries, "employer");
  const headers = [
    "Employee ID",
    "Name",
    "Department",
    "Designation",
    "State",
    "Paid days",
    "LOP days",
    ...earnings.map(([, name]) => name),
    "Gross",
    ...deductions.map(([, name]) => name),
    "Total deductions",
    "Net pay",
    ...employer.map(([, name]) => name),
    "Flags",
  ];
  const totals = { earnings: new Map(), deductions: new Map(), employer: new Map(), gross: 0, totalDeductions: 0, net: 0 };
  const add = (map, code, amount) => map.set(code, (map.get(code) || 0) + amount);
  const rows = entries.map((entry) => {
    const snap = entry.employeeSnapshot || {};
    const result = entry.result || {};
    const e = lineMap(result.earnings);
    const d = lineMap(result.deductions);
    const r = lineMap(result.employer);
    for (const [code] of earnings) add(totals.earnings, code, e.get(code)?.amount || 0);
    for (const [code] of deductions) add(totals.deductions, code, d.get(code)?.amount || 0);
    for (const [code] of employer) add(totals.employer, code, r.get(code)?.amount || 0);
    totals.gross += result.gross || 0;
    totals.totalDeductions += result.totalDeductions || 0;
    totals.net += result.net || 0;
    return [
      snap.employeeId || "",
      snap.name || "",
      snap.department || "",
      snap.designation || "",
      snap.state || "",
      result.days?.paid ?? "",
      result.days?.lop ?? "",
      ...earnings.map(([code]) => rupees(e.get(code)?.amount || 0)),
      rupees(result.gross),
      ...deductions.map(([code]) => rupees(d.get(code)?.amount || 0)),
      rupees(result.totalDeductions),
      rupees(result.net),
      ...employer.map(([code]) => rupees(r.get(code)?.amount || 0)),
      flagsOf(entry),
    ];
  });
  const totalRow = [
    "Total",
    `${entries.length} employee(s)`,
    "",
    "",
    "",
    "",
    "",
    ...earnings.map(([code]) => rupees(totals.earnings.get(code))),
    rupees(totals.gross),
    ...deductions.map(([code]) => rupees(totals.deductions.get(code))),
    rupees(totals.totalDeductions),
    rupees(totals.net),
    ...employer.map(([code]) => rupees(totals.employer.get(code))),
    "",
  ];
  return { headers, rows: entries.length ? [...rows, totalRow] : [], totals: { employees: entries.length, gross: totals.gross, totalDeductions: totals.totalDeductions, net: totals.net } };
};

// ---------------------------------------------------------------- statutory

const deductionOf = (entry, code) => (entry.result?.deductions || []).find((d) => d.code === code)?.amount || 0;

export const statutorySummary = (entries) => {
  const pf = [];
  const esi = [];
  const pt = new Map();
  const lwf = new Map();
  for (const entry of entries) {
    const snap = entry.employeeSnapshot || {};
    const s = entry.result?.statutory || {};
    const who = { employeeId: snap.employeeId || "", name: snap.name || "" };
    if (s.pf) pf.push({ ...who, uan: snap.uan || "", wage: s.pf.wage, base: s.pf.base, epsWage: s.pf.epsWage, employee: s.pf.employee, eps: s.pf.eps, epf: s.pf.epf, employer: s.pf.employer });
    if (s.esi) esi.push({ ...who, esicNumber: snap.esicNumber || "", wage: s.esi.wage, employee: s.esi.employee, employer: s.esi.employer });
    if (s.pt && deductionOf(entry, "PT") > 0) {
      const row = pt.get(s.pt.state) || { state: s.pt.state, employees: 0, amount: 0 };
      row.employees += 1;
      row.amount += s.pt.amount;
      pt.set(s.pt.state, row);
    }
    if (s.lwf && (s.lwf.employee > 0 || s.lwf.employer > 0)) {
      const row = lwf.get(s.lwf.state) || { state: s.lwf.state, employees: 0, employee: 0, employer: 0 };
      row.employees += 1;
      row.employee += s.lwf.employee;
      row.employer += s.lwf.employer;
      lwf.set(s.lwf.state, row);
    }
  }
  const total = (rows, keys) => Object.fromEntries(keys.map((k) => [k, sum(rows.map((r) => r[k]))]));
  const byState = (map) => [...map.values()].sort((a, b) => a.state.localeCompare(b.state));
  return {
    pf: { rows: pf, totals: { employees: pf.length, ...total(pf, ["wage", "base", "employee", "eps", "epf", "employer"]) } },
    esi: { rows: esi, totals: { employees: esi.length, ...total(esi, ["wage", "employee", "employer"]) } },
    pt: { rows: byState(pt), totals: { employees: sum([...pt.values()].map((r) => r.employees)), amount: sum([...pt.values()].map((r) => r.amount)) } },
    lwf: { rows: byState(lwf), totals: { employees: sum([...lwf.values()].map((r) => r.employees)), employee: sum([...lwf.values()].map((r) => r.employee)), employer: sum([...lwf.values()].map((r) => r.employer)) } },
  };
};

export const STATUTORY_PARTS = Object.freeze(["pf", "esi", "pt", "lwf"]);

export const statutoryTable = (summary, part) => {
  const r = rupees;
  switch (part) {
    case "pf":
      return {
        headers: ["Employee ID", "Name", "UAN", "PF wage", "Wage for contribution", "EPS wage", "Employee PF", "Employer EPS", "Employer EPF", "Employer total"],
        rows: [
          ...summary.pf.rows.map((x) => [x.employeeId, x.name, x.uan, r(x.wage), r(x.base), r(x.epsWage), r(x.employee), r(x.eps), r(x.epf), r(x.employer)]),
          ["Total", `${summary.pf.totals.employees} employee(s)`, "", r(summary.pf.totals.wage), r(summary.pf.totals.base), "", r(summary.pf.totals.employee), r(summary.pf.totals.eps), r(summary.pf.totals.epf), r(summary.pf.totals.employer)],
        ],
      };
    case "esi":
      return {
        headers: ["Employee ID", "Name", "ESIC number", "ESI wage", "Employee ESI", "Employer ESI"],
        rows: [
          ...summary.esi.rows.map((x) => [x.employeeId, x.name, x.esicNumber, r(x.wage), r(x.employee), r(x.employer)]),
          ["Total", `${summary.esi.totals.employees} employee(s)`, "", r(summary.esi.totals.wage), r(summary.esi.totals.employee), r(summary.esi.totals.employer)],
        ],
      };
    case "pt":
      return {
        headers: ["State", "Employees", "Professional Tax"],
        rows: [...summary.pt.rows.map((x) => [x.state, x.employees, r(x.amount)]), ["Total", summary.pt.totals.employees, r(summary.pt.totals.amount)]],
      };
    case "lwf":
      return {
        headers: ["State", "Employees", "Employee LWF", "Employer LWF"],
        rows: [...summary.lwf.rows.map((x) => [x.state, x.employees, r(x.employee), r(x.employer)]), ["Total", summary.lwf.totals.employees, r(summary.lwf.totals.employee), r(summary.lwf.totals.employer)]],
      };
    default:
      throw Object.assign(new Error("Choose pf, esi, pt or lwf."), { statusCode: 400, fields: { part: "Choose pf, esi, pt or lwf." } });
  }
};

// ---------------------------------------------------------------- bank list

const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });

// The company account salaries are paid from: active, approved, verified,
// used for salary; the primary one if several are. No guessing between
// several non-primary salary accounts.
export const salaryAccountOf = (accounts = []) => {
  const salary = accounts.filter((a) => a.status !== "closed" && a.approvalStatus === "approved" && (a.purposes || []).includes("salary"));
  if (!salary.length) throw fail(409, "The company has no approved bank account for salary. Add one in Company profile > Bank accounts with the purpose \"Salary disbursement\".");
  const primary = salary.filter((a) => a.isPrimary);
  const account = primary.length === 1 ? primary[0] : salary.length === 1 ? salary[0] : null;
  if (!account) throw fail(409, "The company has several salary accounts and none is primary. Make one of them primary.");
  if (account.verificationStatus !== "verified") throw fail(409, `The salary account ending ${account.accountNumberLast4} is not verified yet. Verify it before exporting the bank transfer list.`);
  return account;
};

const IFSC = /^[A-Z]{4}0[A-Z0-9]{6}$/;

// entries + live bank details (by employee id: { holder, accountNumber,
// ifsc, bankName }) -> rows to pay and problems to fix (left out).
export const bankTransferList = (run, entries, bankByEmployee, debit) => {
  const narration = `Salary ${monthLabel(run.month)}`;
  const rows = [];
  const problems = [];
  const warnings = [];
  for (const entry of entries) {
    const snap = entry.employeeSnapshot || {};
    const who = `${snap.employeeId || ""} ${snap.name || ""}`.trim();
    const net = entry.result?.net ?? 0;
    if (net <= 0) {
      problems.push({ employeeId: snap.employeeId, name: snap.name, problem: "Net pay is zero: nothing to transfer." });
      continue;
    }
    const bank = bankByEmployee.get(String(entry.employee)) || {};
    const accountNumber = String(bank.accountNumber || "").replace(/\s+/g, "");
    const ifsc = String(bank.ifsc || "").toUpperCase().trim();
    if (!/^\d{6,20}$/.test(accountNumber)) {
      problems.push({ employeeId: snap.employeeId, name: snap.name, problem: "No valid bank account number on the employee's profile." });
      continue;
    }
    if (!IFSC.test(ifsc)) {
      problems.push({ employeeId: snap.employeeId, name: snap.name, problem: "No valid IFSC on the employee's profile." });
      continue;
    }
    if (snap.bank?.accountLast4 && snap.bank.accountLast4 !== accountNumber.slice(-4)) {
      warnings.push({ employeeId: snap.employeeId, name: snap.name, warning: `${who}: the bank account changed after the payroll was calculated (was ending ${snap.bank.accountLast4}). The list uses the current account.` });
    }
    rows.push({ employeeId: snap.employeeId || "", name: snap.name || "", holder: bank.holder || snap.name || "", accountNumber, ifsc, bankName: bank.bankName || "", amount: net });
  }
  return {
    narration,
    debit: { holder: debit.holderName, accountLast4: debit.accountNumberLast4, ifsc: debit.ifsc, bankName: debit.bankName },
    rows,
    problems,
    warnings,
    total: sum(rows.map((r) => r.amount)),
  };
};

export const bankTransferTable = (list, debitAccountNumber) => ({
  headers: ["Debit account", "Debit IFSC", "Beneficiary name", "Beneficiary account", "Beneficiary IFSC", "Beneficiary bank", "Amount", "Narration", "Employee ID"],
  rows: list.rows.map((r) => [debitAccountNumber, list.debit.ifsc, r.holder, r.accountNumber, r.ifsc, r.bankName, rupees(r.amount), list.narration, r.employeeId]),
});
