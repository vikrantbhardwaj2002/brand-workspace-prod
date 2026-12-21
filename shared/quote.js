// First Cost (Quote): what the influencer quotes per deliverable, before the final cost is agreed.
// Stored as JSON on influencer_campaigns.quoted_cost_breakdown (migrations/0026):
//   { items: [{ deliverable: "YT dedicated", cost: 80000, views: 85000 }, ...] }
// CPV = cost ÷ views is never stored: cpv() works it out wherever it is shown.
// The backend (checks before saving) and the frontend (form, paste from sheet) both use this file.

export const DELIVERABLES = ["YT dedicated", "YT integrated", "YT Shorts", "Insta reel", "Insta story", "Insta collab", "Other"];
export const MAX_QUOTE_LINES = 10;
export const MAX_DELIVERABLE_LENGTH = 40;

const isBlank = (v) => v === "" || v === null || v === undefined;

// Cost per view, or null when it can't be worked out (no cost, or no / zero views).
export function cpv(cost, views) {
  const c = Number(cost);
  const v = Number(views);
  if (isBlank(cost) || isBlank(views) || !Number.isFinite(c) || !Number.isFinite(v) || v <= 0) return null;
  return c / v;
}

// Totals of every line (lines can be alternatives, so this is "if all were taken").
// CPV only when every line has views; otherwise null.
export function quoteTotals(items) {
  const lines = items ?? [];
  const cost = lines.reduce((s, l) => s + (Number(l.cost) || 0), 0);
  const allViews = lines.length > 0 && lines.every((l) => Number(l.views) > 0);
  const views = lines.reduce((s, l) => s + (Number(l.views) || 0), 0);
  return { cost, views, cpv: allViews ? cost / views : null };
}

function toAmount(value, what, { integer = false } = {}) {
  const n = Number(value);
  if (!Number.isFinite(n)) throw new Error(`${what} must be a number.`);
  if (n < 0) throw new Error(`${what} cannot be negative.`);
  if (integer && !Number.isInteger(n)) throw new Error(`${what} must be a whole number.`);
  return n;
}

// Checks and tidies the quote. Returns { items: [...] } or null when nothing is entered.
// Lines with no deliverable, cost and views are ignored (empty rows in the form).
// Throws an Error with a message for the user when something is wrong.
export function normalizeQuote(input) {
  if (isBlank(input)) return null;
  const value = typeof input === "string" ? JSON.parse(input) : input;
  const items = Array.isArray(value) ? value : value?.items;
  if (items === undefined || items === null) return null;
  if (!Array.isArray(items)) throw new Error("First Cost (Quote) must be a list of deliverables.");
  const lines = items
    .map((l) => ({ deliverable: String(l?.deliverable ?? "").trim().replace(/\s+/g, " "), cost: l?.cost, views: l?.views }))
    .filter((l) => l.deliverable || !isBlank(l.cost) || !isBlank(l.views));
  if (!lines.length) return null;
  if (lines.length > MAX_QUOTE_LINES) throw new Error(`First Cost (Quote) can have at most ${MAX_QUOTE_LINES} lines.`);
  return {
    items: lines.map((l, i) => {
      const name = l.deliverable || `Line ${i + 1}`;
      if (!l.deliverable) throw new Error(`First Cost (Quote) line ${i + 1}: choose a deliverable.`);
      if (l.deliverable.length > MAX_DELIVERABLE_LENGTH) throw new Error(`First Cost (Quote): "${l.deliverable}" can be at most ${MAX_DELIVERABLE_LENGTH} characters.`);
      if (isBlank(l.cost)) throw new Error(`First Cost (Quote): enter the cost for ${name}.`);
      return {
        deliverable: l.deliverable,
        cost: toAmount(l.cost, `First Cost (Quote) ${name} cost`),
        views: isBlank(l.views) ? null : toAmount(l.views, `First Cost (Quote) ${name} views`, { integer: true }),
      };
    }),
  };
}

// The sheet's short names → a DELIVERABLES name. Unknown → null (the caller keeps it as "Other").
export function deliverableOf(name) {
  const key = String(name).toLowerCase().replace(/[^a-z]/g, "");
  if (!key) return null;
  if (key.includes("short")) return "YT Shorts";
  if (key.includes("story")) return "Insta story";
  if (key.includes("collab")) return "Insta collab";
  if (["in", "int", "integrated", "integration", "ytin", "ytint", "ytintegrated", "integratedvideo"].includes(key)) return "YT integrated";
  if (["d", "ded", "dedicated", "dedicatedvideo", "ytd", "ytded", "ytdedicated", "yt", "youtube"].includes(key)) return "YT dedicated";
  if (key.includes("reel") || ["insta", "ig", "instagram"].includes(key)) return "Insta reel";
  return null;
}

// "80K" → 80000, "1.6L" → 160000, "2,00,000" → 200000, "1.2 Cr" → 12000000.
export function parseAmount(text) {
  const m = String(text).trim().replace(/₹/g, "").match(/^([\d,]*\.?\d+)\s*(k|l|lakh|lakhs|lac|cr|crore)?$/i);
  if (!m) return null;
  const n = Number(m[1].replace(/,/g, ""));
  const unit = (m[2] ?? "").toLowerCase();
  const mult = unit === "k" ? 1e3 : unit.startsWith("l") ? 1e5 : unit.startsWith("c") ? 1e7 : 1;
  return Number.isFinite(n) ? Math.round(n * mult * 100) / 100 : null;
}

// Reads the sheet's First Cost cell, one deliverable per line:
//   "D - 80K"  "yt - shorts - 30k"  "insta - 50k"  "d- 200000"  "in - 165000"
// Total lines ("(1.6L)", "TOTAL - ...") are skipped on purpose. Returns { rows: [{ name, deliverable, cost }], skipped }.
export function parsePastedQuote(text) {
  const rows = [];
  const skipped = [];
  for (const line of String(text ?? "").split(/\n/).map((s) => s.trim().replace(/^"|"$/g, "").trim()).filter(Boolean)) {
    if (/^\(.*\)$/.test(line) || /^total\b/i.test(line)) { skipped.push(line); continue; }
    const m = line.match(/^(.+?)\s*[-:–]\s*(₹?\s*[\d,]*\.?\d+\s*(?:k|l|lakh|lakhs|lac|cr|crore)?)\s*,?$/i);
    const cost = m ? parseAmount(m[2]) : null;
    if (!m || cost === null) { skipped.push(line); continue; }
    const name = m[1].trim();
    rows.push({ name, deliverable: deliverableOf(name), cost });
  }
  return { rows, skipped };
}
