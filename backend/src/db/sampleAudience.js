// Sample (dummy) audience profile and First Cost (Quote) for demo databases, so the "Stage 1" view
// on Home has something to show. Fills only what is empty, and the same campaign always gets the
// same numbers. Called by seed.js; never used on Cloudflare D1.
//
//   node scripts/fill-sample-audience.js [path/to/brand_workspace.db]   fills an existing local database
const CITY_SETS = [
  ["Delhi", "Mumbai", "Bengaluru", "Pune", "Jaipur"],
  ["Mumbai", "Pune", "Ahmedabad", "Surat", "Nagpur"],
  ["Bengaluru", "Chennai", "Hyderabad", "Kochi", "Coimbatore"],
  ["Kolkata", "Delhi", "Lucknow", "Patna", "Guwahati"],
];
const CITY_SHARES = [[26, 18, 12, 8, 6], [31, 15, 11, 9, 5], [22, 19, 14, 7, 6]];
const AGE_SPLITS = [
  { "13-17": 4, "18-24": 41.5, "25-34": 36, "35-44": 13, "45-54": 4.5, "55+": 1 },
  { "18-24": 33, "25-34": 44.2, "35-44": 15.8, "45-54": 5, "55+": 2 },
  { "13-17": 7, "18-24": 48, "25-34": 30.5, "35-44": 10, "45-54": 4.5 },
];
const QUOTES = [
  [{ deliverable: "Insta reel", cost: 35000, views: 120000 }, { deliverable: "Insta story", cost: 8000, views: 30000 }],
  [{ deliverable: "YT integrated", cost: 60000, views: 90000 }, { deliverable: "YT Shorts", cost: 15000, views: 70000 }],
  [{ deliverable: "Insta collab", cost: 45000, views: 150000 }],
  [{ deliverable: "YT dedicated", cost: 90000, views: 110000 }, { deliverable: "Insta reel", cost: 25000, views: 80000 }],
];

export function fillSampleAudience(db) {
  const rows = db.prepare(`SELECT id, male_audience_pct, audience_age_distribution, audience_city_distribution, quoted_cost_breakdown
    FROM influencer_campaigns ORDER BY id`).all();
  const update = db.prepare(`UPDATE influencer_campaigns SET male_audience_pct = ?, female_audience_pct = ?,
    audience_age_distribution = ?, audience_city_distribution = ?, quoted_cost_breakdown = ? WHERE id = ?`);
  for (const row of rows) {
    const n = Number(row.id);
    const male = row.male_audience_pct ?? 15 + (n * 7) % 30;
    const cities = CITY_SETS[n % CITY_SETS.length].map((city, i) => ({ city, pct: CITY_SHARES[n % CITY_SHARES.length][i] }));
    update.run(
      male,
      100 - male,
      row.audience_age_distribution ?? JSON.stringify(AGE_SPLITS[n % AGE_SPLITS.length]),
      row.audience_city_distribution ?? JSON.stringify(cities),
      row.quoted_cost_breakdown ?? JSON.stringify({ items: QUOTES[n % QUOTES.length] }),
      row.id,
    );
  }
  return rows.length;
}

