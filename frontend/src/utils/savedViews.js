// Saved views for the Home dashboard. Frontend-only config: there is no backend table or
// endpoint for them (api.js re-exports these functions).
const clone = (value) => JSON.parse(JSON.stringify(value));

// Saved views are fixed frontend config — there is no backend table or endpoint for them.
// Edit this JSON to add, remove or change views; exactly one should have isDefault: true.
// Campaign ID and Influencer Name are always the first two columns (ViewConfiguration.jsx); `value`
// lists the columns after them. `posts` = what a campaign's opened posts show: "cost" (fees per post)
// or "performance" (live date, views, likes …; the default).
const SAVED_VIEWS = [
  {
    id: "Shortlisting",
    name: "Shortlisting",
    isDefault: true,
    posts: "cost",
    value: ["poc", "category_services", "gender_distribution", "audience_city_distribution", "audience_age_distribution", "quoted_cost_breakdown", "influencer_fee", "agency_fee", "other_cost", "approval_status", "created_at"],
  },
  {
    id: "Inf Perf1",
    name: "Influencer Performance",
    isDefault: false,
    posts: "performance",
    value: ["live_date", "category_services", "poc", { total_cost: "influencer_fee+agency_fee+other_cost" }, "views",{ CPV: "spends/views" }, {"total_engagement":"likes+comments+shares+reposts+saves"},{ CPE: "spends/(likes+comments+shares+reposts+saves)" }, "coupons_applied","coupons_redeemed", "approval_status","ad_video_editors","first_ad_live_date"],
  }
];
// Views are fixed: chosen from the View list on Home, never edited or created in the app.
export async function getViews() {
  return clone(SAVED_VIEWS);
}

