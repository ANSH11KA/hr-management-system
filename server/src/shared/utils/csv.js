// CSV for reports. Pure.
//
// Values are quoted when they hold a comma, quote or line break. Text that
// a spreadsheet would run as a formula (starting with = + - @, a tab or a
// carriage return) is prefixed with an apostrophe; numbers are left alone.
// The file starts with a byte order mark so Excel reads it as UTF-8.

const FORMULA_START = /^[=+\-@\t\r]/;

export const csvValue = (value) => {
  if (value === null || value === undefined) return "";
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "";
  let text = String(value);
  if (FORMULA_START.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

// headers: ["Name", ...]; rows: [[value, ...], ...]
export const toCsv = (headers, rows) =>
  `﻿${[headers, ...rows].map((row) => row.map(csvValue).join(",")).join("\r\n")}\r\n`;

// Send a CSV download.
export const sendCsv = (res, filename, csv) => {
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="${filename.replace(/[^\w.-]/g, "_")}"`);
  res.send(csv);
};
