// CSV export used by every page.
//   downloadCsv("needs-action.csv", ["Profile", "POC"], [["Neha", "Ravi"], …])

// Text starting with = + - @ would run as a formula in Excel: an apostrophe keeps it as text.
// Numbers (also negative ones, and numbers written as text) stay numbers.
const STARTS_LIKE_FORMULA = /^[=+\-@\t\r]/;
const IS_NUMBER = /^[+-]?\d+(\.\d+)?$/;

export function csvCell(value) {
  const text = String(value ?? "");
  const safe = STARTS_LIKE_FORMULA.test(text) && !IS_NUMBER.test(text) ? `'${text}` : text;
  return `"${safe.replace(/"/g, '""')}"`;
}

// Starts with a byte order mark, so Excel reads ₹ and Hindi text correctly.
export const toCsv = (headers, rows) =>
  `﻿${[headers, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n")}`;

export function downloadCsv(filename, headers, rows) {
  const url = URL.createObjectURL(new Blob([toCsv(headers, rows)], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
