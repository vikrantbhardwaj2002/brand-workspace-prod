// ============================================================================
//  api.js — every backend call the frontend makes, grouped page by page
//  (same order as the sidebar). Each function is a dummy that behaves like the
//  real endpoint written above it; to go live, replace its body with a fetch.
//  All real requests send:  Authorization: Bearer <token>   ·   base: /api/v1
// ============================================================================

import { campaigns as seedCampaigns, agencies as seedAgencies, metaAdsPerformance as seedMetaAds, serviceCatalog as seedServiceCatalog } from "./mockData.js";
import { getStoredUser } from "./auth.js";

/* ---------------------------------------------------------------------------
 *  Dummy database (in memory — resets on browser refresh)
 * ------------------------------------------------------------------------- */
const clone = (value) => JSON.parse(JSON.stringify(value));
// Fallback used only if somehow called while signed out (routes are guarded,
// so in practice getCurrentUser resolves to the logged-in JWT user below).
const ANONYMOUS_USER = { id: "anonymous", name: "Unknown User", roles: [] };

let campaignStore = clone(seedCampaigns);
let agencyStore = clone(seedAgencies);

// CATEGORY and SERVICE tables (see Brand_Workspace_Backend_ERD.excalidraw), built from the seed catalog.
const SEED_AUDIT = { created_at: "2026-01-01T09:00:00+05:30", created_by: "System import", modified_at: "2026-01-01T09:00:00+05:30", modified_by: "System import" };
let categoryStore = [...new Set(seedServiceCatalog.map((row) => row.category))]
  .map((name, index) => ({ id: index + 1, name, is_active: true, sort_order: index + 1, remarks: "", ...SEED_AUDIT }));
let serviceStore = seedServiceCatalog.map((row) => ({
  id: row.id,
  category_id: categoryStore.find((category) => category.name === row.category).id,
  service_name: row.service_name,
  is_active: row.is_active,
  sort_order: row.id,
  remarks: "",
  ...SEED_AUDIT,
}));
const categoryName = (categoryId) => categoryStore.find((category) => category.id === categoryId)?.name ?? "";
const sameText = (a, b) => String(a ?? "").trim().toLowerCase() === String(b ?? "").trim().toLowerCase();

// Fields the backend calculates and returns with every campaign (never sent by the frontend).
// end_date = live_date + 30 days.
const CAMPAIGN_DURATION_DAYS = 30;
function addDays(isoDate, days) {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(isoDate ?? ""));
  if (!match) return "";
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + days));
  return date.toISOString().slice(0, 10);
}
const withComputedFields = (campaign) => ({
  ...campaign,
  end_date: addDays(campaign.live_date, CAMPAIGN_DURATION_DAYS),
});


/* ===========================================================================
 *  LOGIN  (all pages)
 *    POST /auth/login   { email, password }  → { token, user }   — see utils/auth.js
 *    GET  /auth/me                           → User
 * ========================================================================= */

// Resolves the signed-in user from the JWT token (see utils/auth.js).
export async function getCurrentUser() {
  const user = getStoredUser();
  return clone(user || ANONYMOUS_USER);
}


/* ===========================================================================
 *  HOME  (dashboard + Edit Campaign dialog)
 *    GET   /campaigns                      → Campaign[]
 *    PATCH /campaigns/{id}   Partial<Campaign>  → Campaign
 *    GET   /services                       → ServiceCatalog[]   (Edit dialog: Category & Services dropdowns)
 *    Saved views                           → fixed JSON below, no backend
 * ========================================================================= */

export async function getCampaigns() {
  return clone(campaignStore.map(withComputedFields));
}

// id = the campaign ID (INFLUENCER_CAMPAIGN.id) — the one key every page and table uses.
export async function updateCampaign(id, updates) {
  const index = campaignStore.findIndex((item) => String(item.id) === String(id));
  if (index < 0) throw new Error("Campaign not found");
  const { end_date: _computed, ...storable } = clone(updates); // end_date is computed, never stored
  campaignStore[index] = { ...campaignStore[index], ...storable };
  return clone(withComputedFields(campaignStore[index]));
}

// Category → service catalog for the Category and Services dropdowns (also used by Add Campaign).
// Returns [{ id, category, service_name, is_active }] — active services in active categories only.
export async function getServiceCatalog() {
  const activeCategoryIds = new Set(categoryStore.filter((category) => category.is_active).map((category) => category.id));
  return clone(serviceStore
    .filter((service) => service.is_active && activeCategoryIds.has(service.category_id))
    .map(({ id, category_id, service_name, is_active }) => ({ id, category: categoryName(category_id), service_name, is_active })));
}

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


/* ===========================================================================
 *  EDITING & GO-LIVE
 *    GET   /editing-go-live        → EditingGoLiveRow[]   (only the columns this page shows)
 *    PATCH /editing-go-live/{id}   → EditingGoLiveRow
 *          body (editor dialog):  { editor_status, editor_status_history, editor_output_url }
 *          body (go-live dialog): { perf_team_status, perf_team_history, per_live_date, ads_name }
 *          Any other field → 400. Backend sets modified_at / modified_by.
 * ========================================================================= */

// Columns returned by GET /editing-go-live (created_at/created_by seed the first history entry).
const EDITING_GO_LIVE_FIELDS = [
  "id", "date", "influencer_name", "category", "content_type",
  "editor_assigned_to", "editor_assigned_to_remarks", "editor_assigned_date",
  "editor_status", "editor_status_history", "editor_output_url",
  "perf_team_status", "perf_team_history", "per_live_date", "ads_name", "ad_rights_days",
  "created_at", "created_by",
];
// The only fields PATCH /editing-go-live/{id} accepts.
const EDITING_GO_LIVE_EDITABLE = [
  "editor_status", "editor_status_history", "editor_output_url",
  "perf_team_status", "perf_team_history", "per_live_date", "ads_name",
];
const toEditingGoLiveRow = (campaign) => Object.fromEntries(
  EDITING_GO_LIVE_FIELDS.filter((field) => campaign[field] !== undefined).map((field) => [field, campaign[field]]),
);

export async function getEditingGoLiveCampaigns() {
  return clone(campaignStore.map(toEditingGoLiveRow));
}

export async function updateEditingGoLiveStatus(id, updates) {
  const rejected = Object.keys(updates ?? {}).filter((field) => !EDITING_GO_LIVE_EDITABLE.includes(field));
  if (rejected.length) throw new Error(`These fields cannot be changed here: ${rejected.join(", ")}`);
  const me = await getCurrentUser();
  const saved = await updateCampaign(id, {
    ...updates,
    modified_at: new Date().toISOString(),
    modified_by: me.name,
  });
  return toEditingGoLiveRow(saved);
}


/* ===========================================================================
 *  META ADS PERFORMANCE
 *    GET /meta-ads             → MetaAds[]    (view only)
 * ========================================================================= */

export async function getMetaAdsPerformance() {
  return clone(seedMetaAds);
}


/* ===========================================================================
 *  ADD CAMPAIGN
 *    POST /campaigns   CampaignInput  → Campaign
 *    GET  /agencies                   → Agency[]          — getAgencies()       (see AGENCIES)
 *    GET  /services                   → ServiceCatalog[]  — getServiceCatalog() (see HOME)
 * ========================================================================= */

export async function createCampaign(campaign) {
  const me = await getCurrentUser();
  const createdAt = campaign.created_at ?? new Date().toISOString();
  const createdBy = campaign.created_by ?? me.name;
  const record = {
    ...clone(campaign),
    id: Math.max(0, ...campaignStore.map((item) => Number(item.id) || 0)) + 1, // assigned by the backend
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
  delete record.end_date; // computed, never stored
  campaignStore.push(record);
  return clone(withComputedFields(record));
}


/* ===========================================================================
 *  AGENCIES
 *    GET   /agencies                                         → Agency[]
 *    POST  /agencies       { agency_name, poc, mobile_number } → Agency
 *    PATCH /agencies/{id}  { agency_name, poc, mobile_number } → Agency
 * ========================================================================= */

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


/* ===========================================================================
 *  CATEGORIES & SERVICES
 *    GET  /categories                                   → Category[]
 *    POST /categories    { name, remarks }              → Category
 *    GET  /services/all                                 → Service[]   (includes inactive)
 *    POST /services      { category_id, service_name, remarks } → Service
 * ========================================================================= */

export async function getCategories() {
  return clone(categoryStore.map((category) => ({
    ...category,
    service_count: serviceStore.filter((service) => service.category_id === category.id).length,
  })));
}

export async function createCategory({ name, remarks = "" }) {
  const me = await getCurrentUser();
  const cleanName = String(name ?? "").trim();
  if (!cleanName) throw new Error("Category name is required.");
  if (categoryStore.some((category) => sameText(category.name, cleanName))) throw new Error(`Category "${cleanName}" already exists.`);
  const now = new Date().toISOString();
  const record = {
    id: Math.max(0, ...categoryStore.map((category) => category.id)) + 1,
    name: cleanName,
    is_active: true,
    sort_order: categoryStore.length + 1,
    remarks: String(remarks ?? "").trim(),
    created_at: now, created_by: me.name, modified_at: now, modified_by: me.name,
  };
  categoryStore = [...categoryStore, record];
  return clone({ ...record, service_count: 0 });
}

export async function getAllServices() {
  return clone(serviceStore.map((service) => ({ ...service, category: categoryName(service.category_id) })));
}

export async function createService({ category_id, service_name, remarks = "" }) {
  const me = await getCurrentUser();
  const categoryId = Number(category_id);
  const cleanName = String(service_name ?? "").trim();
  if (!categoryStore.some((category) => category.id === categoryId)) throw new Error("Select a category.");
  if (!cleanName) throw new Error("Service name is required.");
  if (serviceStore.some((service) => service.category_id === categoryId && sameText(service.service_name, cleanName))) {
    throw new Error(`"${cleanName}" already exists in ${categoryName(categoryId)}.`);
  }
  const now = new Date().toISOString();
  const record = {
    id: Math.max(0, ...serviceStore.map((service) => service.id)) + 1,
    category_id: categoryId,
    service_name: cleanName,
    is_active: true,
    sort_order: serviceStore.length + 1,
    remarks: String(remarks ?? "").trim(),
    created_at: now, created_by: me.name, modified_at: now, modified_by: me.name,
  };
  serviceStore = [...serviceStore, record];
  return clone({ ...record, category: categoryName(categoryId) });
}
