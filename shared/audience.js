// Audience profile of a campaign's influencer: share of audience per age group, and top cities.
// Stored as JSON on influencer_campaigns (migrations/0024, renamed in 0025): audience_age_distribution and audience_city_distribution.
// The backend (checks before saving) and the frontend (form, paste from sheet) both use this file,
// so the rules can never disagree.
//
//   audience_age_distribution: { "18-24": 44.7, "25-34": 35.1 }        groups not entered are left out
//   audience_city_distribution:   [{ city: "Pune", pct: 26 }, ...]         biggest share first, at most MAX_TOP_CITIES

export const AGE_GROUPS = ["13-17", "18-24", "25-34", "35-44", "45-54", "55+"];
export const MAX_TOP_CITIES = 5;
export const MAX_CITY_LENGTH = 25;

const round1 = (n) => Math.round(n * 10) / 10;
const isBlank = (v) => v === "" || v === null || v === undefined;

function toPct(value, what) {
  const n = Number(value);
  if (!Number.isFinite(n)) throw new Error(`${what} must be a number.`);
  if (n < 0 || n > 100) throw new Error(`${what} must be between 0 and 100.`);
  return round1(n);
}

// Checks and tidies the age split. Returns { "18-24": 44.7, ... } with only the groups entered,
// or null when nothing is entered. Throws an Error with a message for the user when something is wrong.
export function normalizeAudienceAge(input) {
  if (isBlank(input)) return null;
  const value = typeof input === "string" ? JSON.parse(input) : input;
  if (typeof value !== "object" || Array.isArray(value)) throw new Error("Audience Age must be a list of age groups.");
  const out = {};
  for (const [group, pct] of Object.entries(value)) {
    if (!AGE_GROUPS.includes(group)) throw new Error(`Audience Age: "${group}" is not an age group (${AGE_GROUPS.join(", ")}).`);
    if (isBlank(pct)) continue;
    out[group] = toPct(pct, `Audience Age ${group}`);
  }
  if (!Object.keys(out).length) return null;
  const total = round1(Object.values(out).reduce((s, n) => s + n, 0));
  if (total > 100) throw new Error(`Audience Age adds up to ${total}%; it cannot be more than 100%.`);
  // Always in AGE_GROUPS order, whatever order the input had.
  return Object.fromEntries(AGE_GROUPS.filter((g) => g in out).map((g) => [g, out[g]]));
}

// Checks and tidies the top cities. Returns [{ city, pct }, ...] sorted biggest first, or null when
// none are entered. Rows with neither a city nor a % are ignored (empty rows in the form).
export function normalizeTopCities(input) {
  if (isBlank(input)) return null;
  const value = typeof input === "string" ? JSON.parse(input) : input;
  if (!Array.isArray(value)) throw new Error("Top Cities must be a list.");
  const rows = value
    .map((row) => ({ city: String(row?.city ?? "").trim().replace(/\s+/g, " "), pct: row?.pct }))
    .filter((row) => row.city || !isBlank(row.pct));
  if (!rows.length) return null;
  if (rows.length > MAX_TOP_CITIES) throw new Error(`Top Cities can have at most ${MAX_TOP_CITIES} cities.`);
  const seen = new Set();
  const out = rows.map(({ city, pct }) => {
    if (!city) throw new Error("Top Cities: every row needs a city name.");
    if (city.length > MAX_CITY_LENGTH) throw new Error(`Top Cities: "${city}" can be at most ${MAX_CITY_LENGTH} characters.`);
    const key = city.toLowerCase();
    if (seen.has(key)) throw new Error(`Top Cities: ${city} is listed twice.`);
    seen.add(key);
    if (isBlank(pct)) throw new Error(`Top Cities: enter a % for ${city}.`);
    return { city, pct: toPct(pct, `Top Cities ${city}`) };
  });
  const total = round1(out.reduce((s, r) => s + r.pct, 0));
  if (total > 100) throw new Error(`Top Cities add up to ${total}%; they cannot be more than 100%.`);
  return out.sort((a, b) => b.pct - a.pct);
}

// Reads "Name - 29.8%" style lines as copied from the Google Sheet. Accepts "-", ":" or a space
// between name and number, an optional "%" and a trailing ",", one per line or comma-separated:
//   "Pune - 29.8%"  "Pune : 31%,"  "Pune: 24.2%"  "Nagpur 9.6%"  "18-24: 44.7%"  "25-34 : 46.1%"
// Returns [{ name, pct }]; lines it cannot read are returned in `skipped`.
export function parsePastedPercents(text) {
  const parts = String(text ?? "")
    .split(/\n|,(?=\s*[A-Za-z0-9])/)
    .map((s) => s.trim())
    .filter(Boolean);
  const rows = [];
  const skipped = [];
  for (const part of parts) {
    const m = part.match(/^(.+?)\s*[-:–]?\s*(\d+(?:\.\d+)?)\s*%?\s*,?$/);
    const name = m?.[1].replace(/[\s:–-]+$/, "").trim();
    if (m && name) rows.push({ name, pct: Number(m[2]) });
    else skipped.push(part);
  }
  return { rows, skipped };
}

// "18 - 24" / "18–24" / "55 +" → the AGE_GROUPS spelling, or null.
export function ageGroupOf(name) {
  const key = String(name).replace(/\s+/g, "").replace(/–/g, "-");
  return AGE_GROUPS.includes(key) ? key : null;
}

// Short text for tables: "Pune 26% · Mumbai 16.4%" and "25-34 (35.1%)" (the biggest age group).
export function topCitiesText(cities) {
  return (cities ?? []).map((c) => `${c.city} ${c.pct}%`).join(" · ");
}
export function mainAgeGroup(age) {
  const entries = Object.entries(age ?? {});
  if (!entries.length) return "";
  const [group, pct] = entries.reduce((best, e) => (e[1] > best[1] ? e : best));
  return `${group} (${pct}%)`;
}
