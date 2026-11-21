import { campaigns as seedCampaigns, agencies as seedAgencies, metaAdsPerformance as seedMetaAds } from "./mockData.js";
import { getStoredUser } from "./auth.js";

const clone = (value) => JSON.parse(JSON.stringify(value));
// Fallback used only if somehow called while signed out (routes are guarded,
// so in practice getCurrentUser resolves to the logged-in JWT user below).
const ANONYMOUS_USER = { id: "anonymous", name: "Unknown User", roles: [] };
let campaignStore = clone(seedCampaigns);
let agencyStore = clone(seedAgencies);
let viewStore = [
  {
    id: "default",
    name: "Default View",
    isDefault: true,
    value: ["poc", { total_cost: "influencer_fee+agency_fee+other_cost" }, "views",{ CPV: "spends/views" }, {"total_engagement":"likes+comments+shares+reposts+saves"},{ CPE: "spends/(likes+comments+shares+reposts+saves)" }, "coupons_applied","coupons_redeemed", "campaign_status", "approval_status","editor_assigned_to","per_live_date"],
  },
  {
    id: "Inf Perf",
    name: "Influencer Performance",
    isDefault: false,
    value: ["poc", { total_cost: "influencer_fee+agency_fee+other_cost" }, "views",{ CPV: "spends/views" }, {"total_engagement":"likes+comments+shares+reposts+saves"},{ CPE: "spends/(likes+comments+shares+reposts+saves)" }, "campaign_status", "approval_status","editor_assigned_to","per_live_date"],
  },
  {
    id: "Approval View",
    name: "Approval Stage View",
    isDefault: false,
    value: ["poc", "total_cost", "influencer_fee", "agency_fee", "other_cost", "campaign_status", "approval_status", "editor_assigned_to","per_live_date"],
  },
];

// Dummy API functions. Replace their internals with fetch/axios calls when the backend is ready.
// Resolves the signed-in user from the JWT token (see utils/auth.js).
// When the real backend is live this can instead fetch /api/auth/me using
// the token; the role/permission logic across the app stays unchanged.
export async function getCurrentUser() {
  const user = getStoredUser();
  return clone(user || ANONYMOUS_USER);
}

export async function getCampaigns() {
  return clone(campaignStore);
}

export async function createCampaign(campaign) {
  const me = await getCurrentUser();
  const createdAt = campaign.created_at ?? new Date().toISOString();
  const createdBy = campaign.created_by ?? me.name;
  const record = {
    ...clone(campaign),
    id: campaign.id ?? `demo-${Date.now()}`,
    created_at: createdAt,
    created_by: createdBy,
    modified_at: campaign.modified_at ?? createdAt,
    modified_by: campaign.modified_by ?? createdBy,
    // keep the status field in step with the seeded history entry
    approval_status: campaign.approval_status || "Pending",
    approval_history: Array.isArray(campaign.approval_history)
      ? clone(campaign.approval_history)
      : [{ user: createdBy, comment: "", status: "Pending", created_at: createdAt }],
  };
  campaignStore.push(record);
  return clone(record);
}

export async function updateCampaign(idOrIndex, updates) {
  const index = typeof idOrIndex === "number"
    ? idOrIndex
    : campaignStore.findIndex((item) => String(item.id) === String(idOrIndex));
  if (index < 0 || index >= campaignStore.length) throw new Error("Campaign not found");
  campaignStore[index] = { ...campaignStore[index], ...clone(updates) };
  return clone(campaignStore[index]);
}

// Meta Ads performance — view-only dataset served by its own endpoint.
export async function getMetaAdsPerformance() {
  return clone(seedMetaAds);
}

export async function getViews() {
  return clone(viewStore);
}

export async function saveViews(views) {
  if (!Array.isArray(views)) throw new TypeError("Views must be an array");
  viewStore = clone(views);
  return clone(viewStore);
}

export async function getAgencies() {
  return clone(agencyStore);
}

export async function createAgency(agency) {
  const me = await getCurrentUser();
  const timestamp = new Date().toISOString();
  const record = {
    id: `agency-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    agency_name: String(agency.agency_name ?? "").trim(),
    poc: String(agency.poc ?? "").trim(),
    mobile_number: String(agency.mobile_number ?? "").trim(),
    created_at: timestamp,
    modified_at: timestamp,
    created_by: me.name,
    modified_by: me.name,
  };
  if (!record.agency_name) throw new Error("Agency Name is required.");
  agencyStore = [record, ...agencyStore];
  return clone(record);
}

export async function updateAgency(agencyId, updates) {
  const me = await getCurrentUser();
  const index = agencyStore.findIndex((item) => String(item.id) === String(agencyId));
  if (index < 0) throw new Error("Agency not found.");
  const current = agencyStore[index];
  const next = {
    ...current,
    agency_name: String(updates.agency_name ?? current.agency_name).trim(),
    poc: String(updates.poc ?? current.poc).trim(),
    mobile_number: String(updates.mobile_number ?? current.mobile_number).trim(),
    // Keep original creation audit fields; update modification audit fields automatically.
    created_at: current.created_at,
    created_by: current.created_by,
    modified_at: new Date().toISOString(),
    modified_by: me.name,
  };
  if (!next.agency_name) throw new Error("Agency Name is required.");
  agencyStore[index] = next;
  return clone(next);
}
