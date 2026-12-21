// Every endpoint, in sidebar order. All paths are under /api/v1 and need
// "Authorization: Bearer <token>" except POST /auth/login and GET /health.
import { createRouter, badRequest, created } from "./http.js";
import { login, listUsersWithRoles } from "./services/users.js";
import {
  listCampaigns, getCampaign, createCampaign, updateCampaign, addCampaignActivity, addPostActivity, listEditingGoLive,
  toPipelineSummaryRow, toPipelineDialogCampaign,
} from "./services/campaigns.js";
import { listAdVideos, createAdVideo, updateAdVideo, updateAdVideoAds, addAdVideoActivity } from "./services/adVideos.js";
import {
  listAgencies, createAgency, updateAgency,
  listActiveServiceCatalog, listCategories, listAllServices, createCategory, createService,
} from "./services/masters.js";
import {
  listCouponReport, listAdsReport, listOrdersReport,
  couponTrend, topCampaigns, issueMonthReport, redeemMonthReport,
} from "./services/performance.js";

const idParam = (value) => {
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0) throw badRequest("Invalid id.");
  return id;
};

export const PUBLIC_ROUTES = new Set(["POST /auth/login", "GET /health"]);

// Who is calling, for login_history. On Cloudflare, CF-Connecting-IP and request.cf are set by
// Cloudflare itself; locally (Node, browser mode) they are missing and saved as NULL.
const clientInfo = (request) => ({
  ipAddress: request.headers.get("CF-Connecting-IP"),
  country: request.cf?.country ?? null,
  userAgent: request.headers.get("User-Agent"),
});

// Handlers get { db, config, params, query, body, me, request, background } and may be async (the router awaits them).
export function buildRoutes() {
  const r = createRouter();

  r.get("/health", () => ({ ok: true }));

  // LOGIN (all pages)
  r.post("/auth/login", ({ db, body, config, request }) => login(db, body, config, clientInfo(request)));
  r.get("/users/roles", ({ db }) => listUsersWithRoles(db)); // "Send to" dropdowns (filtered by workflows.js)

  // HOME (dashboard + Edit Campaign dialog + approval / status dialogs)
  r.get("/campaigns", ({ db, query }) => listCampaigns(db, query)); // ?years=&months= (Month / Year filter)
  r.get("/campaigns/:id", ({ db, params }) => getCampaign(db, idParam(params.id)));
  r.patch("/campaigns/:id", ({ db, params, body, me }) => updateCampaign(db, idParam(params.id), body, me));
  r.post("/campaigns/:id/activities", ({ db, params, body, me }) => addCampaignActivity(db, idParam(params.id), body, me));
  // A post goes live (Live date + Video link), is dropped or revived; returns the whole campaign.
  r.post("/posts/:id/activities", ({ db, params, body, me }) => addPostActivity(db, idParam(params.id), body, me));
  r.get("/services", ({ db }) => listActiveServiceCatalog(db));

  // AD VIDEOS (Edit Campaign dialog; their editor / perf steps are also used by Editing & Go-Live and Pipeline Summary)
  r.get("/campaigns/:id/ad-videos", ({ db, params }) => listAdVideos(db, idParam(params.id)));
  r.post("/campaigns/:id/ad-videos", async ({ db, params, body, me, config, background }) =>
    created(await createAdVideo(db, idParam(params.id), body, me, { config, background }))); // a Direct video emails at once
  r.patch("/ad-videos/:id", ({ db, params, body, me }) => updateAdVideo(db, idParam(params.id), body, me));
  r.patch("/ad-videos/:id/ads", ({ db, params, body, me }) => updateAdVideoAds(db, idParam(params.id), body, me));
  r.post("/ad-videos/:id/activities", ({ db, params, body, me, config, background }) =>
    addAdVideoActivity(db, idParam(params.id), body, me, { config, background })); // → "Sent for performance" also emails (adVideos.js)

  // EDITING & GO-LIVE (one row per ad video)
  r.get("/editing-go-live", ({ db, query, me }) => listEditingGoLive(db, query, me));

  // PIPELINE SUMMARY (one slim row per campaign; the page filters and totals in the browser.
  // /:id = one campaign's statuses + histories for the dialogs.
  // Activities from those dialogs use the Home and Ad Videos endpoints above.)
  r.get("/pipeline-summary", async ({ db, query }) => (await listCampaigns(db, query)).map(toPipelineSummaryRow));
  r.get("/pipeline-summary/:id", async ({ db, params }) => toPipelineDialogCampaign(await getCampaign(db, idParam(params.id))));

  // INFLUENCER PERFORMANCE (view only; date filters here, every other filter in the browser)
  r.get("/influencer-performance/coupons", ({ db, query }) => listCouponReport(db, query));
  r.get("/influencer-performance/ads", ({ db, query }) => listAdsReport(db, query));
  r.get("/influencer-performance/orders", ({ db, query, me }) => listOrdersReport(db, query, me)); // mobile masked unless admin
  r.get("/influencer-performance/coupon-trend", ({ db, query }) => couponTrend(db, query));
  r.get("/influencer-performance/top-campaigns", ({ db, query }) => topCampaigns(db, query));
  r.get("/influencer-performance/issue-month", ({ db, query }) => issueMonthReport(db, query));
  r.get("/influencer-performance/redeem-month", ({ db, query }) => redeemMonthReport(db, query));

  // ADD CAMPAIGN
  r.post("/campaigns", async ({ db, body, me }) => created(await createCampaign(db, body, me)));

  // AGENCIES
  r.get("/agencies", ({ db }) => listAgencies(db));
  r.post("/agencies", async ({ db, body, me }) => created(await createAgency(db, body, me)));
  r.patch("/agencies/:id", ({ db, params, body, me }) => updateAgency(db, idParam(params.id), body, me));

  // CATEGORIES & SERVICES
  r.get("/categories", ({ db }) => listCategories(db));
  r.post("/categories", async ({ db, body, me }) => created(await createCategory(db, body, me)));
  r.get("/services/all", ({ db }) => listAllServices(db));
  r.post("/services", async ({ db, body, me }) => created(await createService(db, body, me)));

  return r;
}
