// Month / Year filter on a campaign's `date` column, for the pages that load campaigns
// (Home, Editing & Go-Live, Pipeline Summary). The pages call the API again when Month or Year
// changes; every other filter runs in the browser.
//
//   ?years=2025,2026&months=1,3     (lists, as Home's multi-selects send them)
//   ?year=2026&month=11             (single values work too)
//   left out or empty = all
//
// `date` holds either "2026-11-24" (Add Campaign form) or "Jan-2026" / "January 2026" (older
// records) — the same two formats frontend/src/utils/dateParts.js reads.
import { badRequest } from "../http.js";

const DATE = "TRIM(c.date)";
const IS_ISO = `${DATE} GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]*'`;
const IS_NAMED = `${DATE} GLOB '[A-Za-z][A-Za-z][A-Za-z]*[0-9][0-9][0-9][0-9]'`;
const MONTH_KEYS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

export const CAMPAIGN_YEAR = `(CASE WHEN ${IS_ISO} THEN substr(${DATE}, 1, 4) WHEN ${IS_NAMED} THEN substr(${DATE}, -4) END)`;
export const CAMPAIGN_MONTH = `(CASE WHEN ${IS_ISO} THEN substr(${DATE}, 6, 2) WHEN ${IS_NAMED} THEN CASE lower(substr(${DATE}, 1, 3)) ${
  MONTH_KEYS.map((key, i) => `WHEN '${key}' THEN '${String(i + 1).padStart(2, "0")}'`).join(" ")
} END END)`;

export function readList(query, plural, single, min, max, label) {
  const raw = [query.get(plural), query.get(single)].filter((v) => v !== null && v !== "").join(",");
  if (!raw) return [];
  const values = raw.split(",").map((part) => part.trim()).filter(Boolean).map(Number);
  if (values.some((n) => !Number.isInteger(n) || n < min || n > max)) throw badRequest(`Invalid ${label}.`);
  return [...new Set(values)];
}

// → { sql: "AND …" or "", args } to add to a query on influencer_campaigns c.
export function campaignDateFilter(query) {
  if (!query) return { sql: "", args: [] };
  const years = readList(query, "years", "year", 2000, 2100, "year");
  const months = readList(query, "months", "month", 1, 12, "month");
  const parts = [];
  const args = [];
  if (years.length) {
    parts.push(`${CAMPAIGN_YEAR} IN (${years.map(() => "?").join(", ")})`);
    args.push(...years.map(String));
  }
  if (months.length) {
    parts.push(`${CAMPAIGN_MONTH} IN (${months.map(() => "?").join(", ")})`);
    args.push(...months.map((m) => String(m).padStart(2, "0")));
  }
  return { sql: parts.map((p) => ` AND ${p}`).join(""), args };
}
