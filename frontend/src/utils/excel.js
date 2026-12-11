// Excel (.xlsx) export with several tabs. Generic: callers describe sheets, this file only writes them.
//
//   await downloadWorkbook("campaigns.xlsx", [
//     { name: "Campaigns", columns: [{ header: "Campaign ID", type: "number" }, …], rows: [[1018, …], …] },
//     { name: "Posts",     columns: […], rows: […] },
//   ]);
//
// Column types: "text" (default), "id" (plain whole number), "number", "money" (₹, whole rupees), "money2" (₹, 2 decimals),
// "date" ("YYYY-MM-DD" → a real Excel date; anything else stays text), "link" (http(s) → clickable).
// ExcelJS is loaded only when an export runs, so it does not slow down the page.
// Cells are always written as values, never formulas, so text like "=1+1" cannot run in Excel.

const NUMBER_FORMATS = {
  id: "0", // Campaign ID, post number: no thousands comma (1001, not 1,001)
  number: "#,##0",
  money: '"₹"#,##0',
  money2: '"₹"#,##0.00',
  date: "dd-mmm-yyyy",
};

const isBlank = (value) => value === null || value === undefined || value === "";

function cellValue(value, type) {
  if (isBlank(value)) return null;
  if (type === "id" || type === "number" || type === "money" || type === "money2") {
    const n = Number(value);
    return Number.isFinite(n) ? n : String(value);
  }
  if (type === "date") {
    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value));
    return match ? new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]))) : String(value);
  }
  if (type === "link" && /^https?:\/\//i.test(String(value).trim())) {
    const url = String(value).trim();
    return { text: url, hyperlink: url };
  }
  return String(value);
}

function addSheet(workbook, { name, columns, rows }) {
  const sheet = workbook.addWorksheet(name, { views: [{ state: "frozen", ySplit: 1 }] }); // header row stays in view
  sheet.columns = columns.map((column) => ({
    header: column.header,
    width: Math.min(45, Math.max(12, String(column.header).length + 4)),
    style: NUMBER_FORMATS[column.type] ? { numFmt: NUMBER_FORMATS[column.type] } : {},
  }));
  rows.forEach((row) => sheet.addRow(columns.map((column, i) => cellValue(row[i], column.type))));
  const header = sheet.getRow(1);
  header.font = { bold: true };
  header.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFEFEBFA" } };
  sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: Math.max(1, columns.length) } };
}

export async function downloadWorkbook(filename, sheets) {
  const loaded = await import("exceljs");
  const ExcelJS = loaded.default ?? loaded; // CommonJS build: the classes may sit on `default`
  const workbook = new ExcelJS.Workbook();
  sheets.forEach((sheet) => addSheet(workbook, sheet));
  const buffer = await workbook.xlsx.writeBuffer();
  const url = URL.createObjectURL(new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
