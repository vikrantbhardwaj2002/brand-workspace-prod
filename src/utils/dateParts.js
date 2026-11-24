// Year/month of a campaign's `date` column, used by the Month/Year filters.
// Handles both formats in the data: "2026-11-24" (Add Campaign form) and "Jan-2026" (older records).
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

export function dateParts(value) {
  const text = String(value ?? "").trim();
  let match = text.match(/^(\d{4})-(\d{2})/);
  if (match) return { year: match[1], month: match[2] };
  match = text.match(/^([A-Za-z]{3})[A-Za-z]*[-\s](\d{4})$/);
  if (match) {
    const index = MONTHS.indexOf(match[1].toLowerCase());
    if (index >= 0) return { year: match[2], month: String(index + 1).padStart(2, "0") };
  }
  return { year: "", month: "" };
}
