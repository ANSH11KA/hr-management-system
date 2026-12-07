// TDS entry and import. Pure.
//
// For this MVP TDS is not computed by payroll: HR enters or imports the
// month's amount per employee. The estimate is only shown, labelled, and
// used only if HR copies it in.
import { toPaise, sum } from "./money.js";
import { tdsEstimate } from "./statutoryRules.js";

export const ESTIMATE_LABEL = "Estimate only: new tax regime on the projected salary, before declarations, other income or earlier employers. Check before using.";

const fail = (message, fields) => Object.assign(new Error(message), { statusCode: 400, ...(fields ? { fields } : {}) });

// Minimal CSV: commas, double quotes ("" inside quotes), CRLF or LF.
export const parseCsv = (text) => {
  const rows = [];
  let row = [];
  let cell = "";
  let quoted = false;
  const input = String(text || "").replace(/^﻿/, "");
  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (quoted) {
      if (ch === '"' && input[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && input[i + 1] === "\n") i += 1;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  if (cell !== "" || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ""));
};

// rows from the CSV -> [{ employeeId, amount, note }] or a 400 listing
// every problem by line; nothing is imported unless every line is right.
// known: Map(employeeId code -> employee _id) of the run's employees.
export const parseTdsImport = (text, known) => {
  const rows = parseCsv(text);
  if (!rows.length) throw fail("The file is empty.", { csv: "Add a header and one line per employee." });
  const header = rows[0].map((h) => h.trim().toLowerCase().replace(/[^a-z]/g, ""));
  const idCol = header.findIndex((h) => ["employeeid", "empid", "employeecode"].includes(h));
  const amountCol = header.findIndex((h) => ["amount", "tds", "tdsamount"].includes(h));
  const noteCol = header.findIndex((h) => ["note", "remarks"].includes(h));
  if (idCol < 0 || amountCol < 0) throw fail("The header must have employeeId and amount columns.", { csv: "Header: employeeId,amount[,note]" });
  const errors = {};
  const seen = new Set();
  const lines = [];
  rows.slice(1).forEach((cells, index) => {
    const line = index + 2;
    const code = String(cells[idCol] ?? "").trim();
    const at = (message) => {
      errors[`line ${line}`] = message;
    };
    if (!code) return at("Employee ID is missing.");
    if (!known.has(code)) return at(`${code} is not an employee of this company paid this month.`);
    if (seen.has(code)) return at(`${code} appears more than once.`);
    seen.add(code);
    let amount;
    try {
      amount = toPaise(String(cells[amountCol] ?? "").trim(), { label: "Amount" });
    } catch (error) {
      return at(`${code}: ${error.message}`);
    }
    lines.push({ employeeId: code, employee: known.get(code), amount, note: String(cells[noteCol] ?? "").trim().slice(0, 300) });
  });
  if (Object.keys(errors).length) throw fail(`${Object.keys(errors).length} line(s) need fixing; nothing was imported.`, errors);
  if (!lines.length) throw fail("No lines to import.", { csv: "Add one line per employee under the header." });
  return lines;
};

// The labelled monthly estimate from a salary assignment and the TDS rule.
// Taxable earnings of the structure x 12 (one-offs and arrears not known).
export const estimateFor = (assignment, components, params) => {
  if (!assignment || !params) return null;
  const taxableMonthly = sum((assignment.earnings || []).filter((e) => components.get(e.code)?.taxable).map((e) => e.amount));
  const out = tdsEstimate(taxableMonthly * 12, params);
  return { monthly: out.monthly, annualTaxable: out.annualTaxable, annualTax: out.annualTax, label: ESTIMATE_LABEL };
};
