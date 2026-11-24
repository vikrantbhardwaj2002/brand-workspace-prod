// Saved views for the Home dashboard. Frontend-only config: there is no backend table or
// endpoint for them (api.js re-exports these functions).
const clone = (value) => JSON.parse(JSON.stringify(value));

// Saved views are fixed frontend config — there is no backend table or endpoint for them.
// Edit this JSON to add, remove or change views; exactly one should have isDefault: true.
const SAVED_VIEWS = [
  {
    id: "Inf Perf1",
    name: "Influencer Performance",
    isDefault: false,
    value: ["poc", { total_cost: "influencer_fee+agency_fee+other_cost" }, "views",{ CPV: "spends/views" }, {"total_engagement":"likes+comments+shares+reposts+saves"},{ CPE: "spends/(likes+comments+shares+reposts+saves)" }, "coupons_applied","coupons_redeemed", "campaign_status", "approval_status","editor_assigned_to","per_live_date"],
  },
  {
    id: "Approval View",
    name: "Approval Stage View",
    isDefault: true,
    value: ["poc", "total_cost", "influencer_fee", "agency_fee", "other_cost", "campaign_status", "approval_status", "editor_assigned_to","per_live_date"],
  },
];
// Views changed in the UI last only for the current browser session (reset on refresh).
let viewStore = clone(SAVED_VIEWS);

export async function getViews() {
  return clone(viewStore);
}

export async function saveViews(views) {
  if (!Array.isArray(views)) throw new TypeError("Views must be an array");
  viewStore = clone(views);
  return clone(viewStore);
}
