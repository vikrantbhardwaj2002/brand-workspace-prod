import { quoteTotals } from "../../../shared/quote.js";

// Audience and First Cost (Quote) columns of the Home table and its Excel export, as one line of text.
// The values are the JSON a campaign carries (shared/audience.js, shared/quote.js).
const pct = (n) => `${Math.round(Number(n) * 10) / 10}%`;
const rupees = (n) => `₹${Math.round(Number(n) || 0).toLocaleString("en-IN")}`;
const blank = (v) => v === "" || v === null || v === undefined;

export const AUDIENCE_COLUMNS = ["gender_distribution", "audience_city_distribution", "audience_age_distribution", "quoted_cost_breakdown"];

// "Male 60% · Female 40%", "Pune 26% · Delhi 20%", "18-24 44.7% · 25-34 35.1%",
// "YT dedicated ₹80,000 · Insta reel ₹20,000"; "" when nothing is entered.
export function audienceText(id, c) {
  if (id === "gender_distribution") {
    return [["Male", c?.male_audience_pct], ["Female", c?.female_audience_pct]]
      .filter(([, v]) => !blank(v)).map(([label, v]) => `${label} ${pct(v)}`).join(" · ");
  }
  if (id === "audience_city_distribution") {
    return (Array.isArray(c?.audience_city_distribution) ? c.audience_city_distribution : [])
      .map((row) => `${row.city} ${pct(row.pct)}`).join(" · ");
  }
  if (id === "audience_age_distribution") {
    const ages = c?.audience_age_distribution && typeof c.audience_age_distribution === "object" ? c.audience_age_distribution : {};
    return Object.entries(ages).map(([group, v]) => `${group} ${pct(v)}`).join(" · ");
  }
  if (id === "quoted_cost_breakdown") {
    return (c?.quoted_cost_breakdown?.items ?? []).map((line) => `${line.deliverable} ${rupees(line.cost)}`).join(" · ");
  }
  return "";
}

// The Home table cell: { main, sub, detail, sort } or null when nothing is entered.
//   main   bold first line (the value to compare down the column)
//   sub    muted second line
//   detail the full list, shown on hover
//   sort   the number the column sorts by (female %, biggest share, quote total)
//   table  { head?, rows, foot? }: every value as a small table, shown when the row's profile is
//          opened (a click on any of these cells)
const lines = (rows) => rows.join("\n");
export function audienceSummary(id, c) {
  if (id === "gender_distribution") {
    const female = Number(c?.female_audience_pct), male = Number(c?.male_audience_pct);
    const hasF = !blank(c?.female_audience_pct), hasM = !blank(c?.male_audience_pct);
    if (!hasF && !hasM) return null;
    const sides = [["F", female, hasF], ["M", male, hasM]].filter(([, , has]) => has).sort((a, b) => b[1] - a[1]);
    return {
      main: `${sides[0][0]} ${pct(sides[0][1])}`,
      sub: sides[1] ? `${sides[1][0]} ${pct(sides[1][1])}` : "",
      detail: "",
      sort: hasF ? female : 100 - male,
      table: { rows: sides.map(([k, v]) => [k === "F" ? "Female" : "Male", pct(v)]) },
    };
  }
  if (id === "audience_city_distribution" || id === "audience_age_distribution") {
    const rows = id === "audience_city_distribution"
      ? (Array.isArray(c?.audience_city_distribution) ? c.audience_city_distribution : []).map((r) => [r.city, Number(r.pct)])
      : Object.entries(c?.audience_age_distribution && typeof c.audience_age_distribution === "object" ? c.audience_age_distribution : {}).map(([g, v]) => [g, Number(v)]);
    if (!rows.length) return null;
    rows.sort((a, b) => b[1] - a[1]);
    const label = ([name, v]) => (id === "audience_city_distribution" ? `${name} ${pct(v)}` : `${name} · ${pct(v)}`);
    const more = rows.length - 1;
    return {
      main: label(rows[0]),
      sub: id === "audience_city_distribution" ? (more ? `+${more} ${more === 1 ? "city" : "cities"}` : "") : (rows[1] ? label(rows[1]) : ""),
      detail: lines(rows.map(label)),
      sort: rows[0][1],
      table: { head: [id === "audience_city_distribution" ? "City" : "Age", "Share"], rows: rows.map(([name, v]) => [name, pct(v)]) },
    };
  }
  if (id === "quoted_cost_breakdown") {
    const items = c?.quoted_cost_breakdown?.items ?? [];
    if (!items.length) return null;
    const { cost: total, views: totalViews, cpv: blendedCpv } = quoteTotals(items); // blended CPV = total cost ÷ total views
    return {
      main: rupees(total),
      sub: `${items.length} ${items.length === 1 ? "deliverable" : "deliverables"}`,
      detail: lines(items.map((l) => {
        const cpv = Number(l.views) > 0 ? ` · CPV ₹${(Number(l.cost) / Number(l.views)).toFixed(2)}` : "";
        return `${l.deliverable} ${rupees(l.cost)}${cpv}`;
      })),
      sort: total,
      table: {
        head: ["Deliverable", "Cost", "Views", "CPV"],
        rows: items.map((l) => {
          const views = Number(l.views) > 0 ? Number(l.views) : null;
          return [l.deliverable, rupees(l.cost), views ? views.toLocaleString("en-IN") : "—", views ? `₹${(Number(l.cost) / views).toFixed(2)}` : "—"];
        }),
        foot: ["Total", rupees(total), totalViews > 0 ? totalViews.toLocaleString("en-IN") : "—", blendedCpv === null ? "—" : `₹${blendedCpv.toFixed(2)}`],
      },
    };
  }
  return null;
}
