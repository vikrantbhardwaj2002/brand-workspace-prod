// ============================================================================
//  api.js — every API call the frontend makes, grouped page by page in sidebar
//  order. Pages import only from here.
//  Every request sends  Authorization: Bearer <token>  and expects JSON back.
//  Errors come back as  { error: { code, message } }  and are thrown as Error(message),
//  which the forms show in the red toast.
//  Server: backend/ (Node + SQLite). Any backend that keeps these paths and JSON
//  shapes can replace it without changing this file. API address: apiConfig.js.
// ============================================================================

import { API_BASE_URL, apiFetch } from "./apiConfig.js";
import { getStoredUser, getToken, logout, SERVER_UNREACHABLE } from "./auth.js";

export class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function request(method, path, body) {
  let response;
  try {
    response = await apiFetch(`${API_BASE_URL}${path}`, {
      method,
      headers: {
        Accept: "application/json",
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        ...(getToken() ? { Authorization: `Bearer ${getToken()}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, "NETWORK_ERROR", SERVER_UNREACHABLE);
  }

  const text = await response.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* non-JSON error page */ }

  if (!response.ok) {
    if (response.status === 401) {
      // Token missing, expired or the user was deactivated → back to the sign-in page.
      logout();
      if (typeof window !== "undefined") window.location.reload();
    }
    if (!data?.error && response.status >= 500) {
      // No JSON error from our API (e.g. the dev proxy's 500 when the backend is stopped).
      throw new ApiError(response.status, "SERVER_UNREACHABLE", SERVER_UNREACHABLE);
    }
    throw new ApiError(response.status, data?.error?.code ?? "HTTP_ERROR", data?.error?.message ?? `Request failed (${response.status}).`);
  }
  return data;
}

const get = (path) => request("GET", path);

// Lists that several components load at once (e.g. three "Send to" dropdowns in one Ad Videos
// dialog): one request is shared by every caller for `ttlMs`, then the next call loads it fresh.
// A failed request is not kept, so the next call tries again. `.clear()` forgets it now.
function sharedLoad(load, ttlMs = 60_000) {
  let promise = null;
  let loadedAt = 0;
  const shared = () => {
    if (!promise || Date.now() - loadedAt > ttlMs) {
      loadedAt = Date.now();
      promise = load().catch((error) => { promise = null; throw error; });
    }
    return promise;
  };
  shared.clear = () => { promise = null; };
  return shared;
}
const post = (path, body) => request("POST", path, body ?? {});
const patch = (path, body) => request("PATCH", path, body ?? {});
const id = (value) => encodeURIComponent(value);

// Query string for the date filters (the only filters the server applies). Empty / missing = all;
// lists are sent comma separated: { years: [2025, 2026], months: [1, 3] } → ?years=2025,2026&months=1,3
const queryString = (params = {}) => {
  const entries = Object.entries(params)
    .map(([key, value]) => [key, Array.isArray(value) ? value.join(",") : value])
    .filter(([, value]) => value !== "" && value != null);
  const search = new URLSearchParams(entries);
  return search.toString() ? `?${search}` : "";
};

/* ── LOGIN (all pages) — POST /auth/login lives in utils/auth.js ─────────────── */

// The signed-in user comes from the JWT (no request needed).
export async function getCurrentUser() {
  return getStoredUser() ?? { id: "anonymous", name: "Unknown User", roles: [] };
}

/* ── HOME ─────────────────────────────────────────────────────────────────────── */

export const getCampaigns = ({ years, months } = {}) => get(`/campaigns${queryString({ years, months })}`);
// Edit Campaign dialog. Workflow statuses in the body are ignored by the server.
export const updateCampaign = (campaignId, updates) => patch(`/campaigns/${id(campaignId)}`, updates);
export const getCampaign = (campaignId) => get(`/campaigns/${id(campaignId)}`);
// Approval dialog. activity = { status, comment, sent_to?, script_link?, draft_link?, post_fees? }
// sent_to = user id of the "Send to" person (required for "Sent for approval", workflows.js).
// post_fees = [{ post_id, influencer_fee, agency_fee, other_cost }] when Negotiation is sent for approval.
export const addCampaignActivity = (campaignId, workflow, activity) =>
  post(`/campaigns/${id(campaignId)}/activities`, { workflow, ...activity });
// A post goes live / is dropped / revived. activity = { status: "Live" | "Dropped" | "Pending", comment, live_date?, video_link? }
// Returns the whole campaign.
export const addPostActivity = (postId, activity) => post(`/posts/${id(postId)}/activities`, activity);
// "Send to" dropdowns: [{ user_id, name, roles }] of every active user with a role.
// The dialogs keep only the people workflows.js allows (sendToOptions).
export const getUsersWithRoles = sharedLoad(() => get("/users/roles"));
// Category → service catalog for the forms; cleared when a category or service is added below.
export const getServiceCatalog = sharedLoad(() => get("/services"));
export { getViews } from "./savedViews.js"; // frontend-only config, no backend

/* ── EDITING & GO-LIVE ───────────────────────────────────────────────────────── */

export const getEditingGoLiveCampaigns = ({ years, months } = {}) => get(`/editing-go-live${queryString({ years, months })}`);

/* ── AD VIDEOS (Home, Editing & Go-Live, Pipeline Summary) ────────────────────── */

export const getAdVideos = (campaignId) => get(`/campaigns/${id(campaignId)}/ad-videos`);
// video = { note, editor_id } (editor_id null = unassigned)
export const createAdVideo = (campaignId, video) => post(`/campaigns/${id(campaignId)}/ad-videos`, video);
export const updateAdVideo = (adVideoId, video) => patch(`/ad-videos/${id(adVideoId)}`, video);
// Ads details: Meta Ads Name / Perf Live Date (perf team) and the Editor Output URL / Meta Ads Code (until Live). Never changes the status.
export const updateAdVideoAds = (adVideoId, ads) => patch(`/ad-videos/${id(adVideoId)}/ads`, ads);
// workflow = "video" (the Ad Video Status); activity = { status, comment, sent_to?, editor_output_url?, meta_ads_code?, per_live_date?, new_editor_id? }
export const addAdVideoActivity = (adVideoId, workflow, activity) =>
  post(`/ad-videos/${id(adVideoId)}/activities`, { workflow, ...activity });

/* ── PIPELINE SUMMARY ────────────────────────────────────────────────────────── */

// One slim row per campaign with its ad videos (statuses, since dates, times sent back, amount); the page totals them.
export const getPipelineSummary = ({ years, months } = {}) => get(`/pipeline-summary${queryString({ years, months })}`);
// One campaign's statuses + histories for the dialogs.
// Activities from those dialogs use addCampaignActivity and addAdVideoActivity.
export const getPipelineCampaign = (campaignId) => get(`/pipeline-summary/${id(campaignId)}`);

/* ── INFLUENCER PERFORMANCE ───────────────────────────────────────────────────── */

export const getCouponReport = ({ years, months }) => get(`/influencer-performance/coupons${queryString({ years, months })}`);
export const getAdsReport = ({ years, months, report_months }) =>
  get(`/influencer-performance/ads${queryString({ years, months, report_months })}`);
export const getOrdersReport = ({ years, months }) => get(`/influencer-performance/orders${queryString({ years, months })}`);
// Coupon Insights (lifetime; the page filters do not apply).
export const getCouponTrend = ({ date_by }) => get(`/influencer-performance/coupon-trend${queryString({ date_by })}`);
export const getTopCampaigns = ({ rank_by }) => get(`/influencer-performance/top-campaigns${queryString({ rank_by })}`);
export const getIssueMonthReport = ({ metric }) => get(`/influencer-performance/issue-month${queryString({ metric })}`);
export const getRedeemMonthReport = ({ metric, date_by }) =>
  get(`/influencer-performance/redeem-month${queryString({ metric, date_by })}`);

/* ── ADD CAMPAIGN ────────────────────────────────────────────────────────────── */

export const createCampaign = (campaign) => post("/campaigns", campaign);

/* ── AGENCIES ────────────────────────────────────────────────────────────────── */

export const getAgencies = () => get("/agencies");
export const createAgency = (agency) => post("/agencies", agency);
export const updateAgency = (agencyId, updates) => patch(`/agencies/${id(agencyId)}`, updates);

/* ── CATEGORIES & SERVICES ───────────────────────────────────────────────────── */

export const getCategories = () => get("/categories");
const withFreshCatalog = (result) => { getServiceCatalog.clear(); return result; };
export const createCategory = (category) => post("/categories", category).then(withFreshCatalog);
export const getAllServices = () => get("/services/all");
export const createService = (service) => post("/services", service).then(withFreshCatalog);
