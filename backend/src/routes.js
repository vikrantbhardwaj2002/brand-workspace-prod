// Every endpoint, in sidebar order. All paths are under /api/v1 and need
// "Authorization: Bearer <token>" except POST /auth/login and GET /health.
import { createRouter, badRequest, created } from "./http.js";
import { login, listUsersWithRoles } from "./services/users.js";
import {
  listCampaigns, getCampaign, createCampaign, updateCampaign, addCampaignActivity, toEditingGoLiveRow,
  toPipelineSummaryRow, toPipelineDialogCampaign,
} from "./services/campaigns.js";
import {
  listAgencies, createAgency, updateAgency,
  listActiveServiceCatalog, listCategories, listAllServices, createCategory, createService,
  listMetaAds,
} from "./services/masters.js";

const idParam = (value) => {
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0) throw badRequest("Invalid id.");
  return id;
};

export const PUBLIC_ROUTES = new Set(["POST /auth/login", "GET /health"]);

// Handlers get { db, config, params, query, body, me } and may be async (the router awaits them).
export function buildRoutes() {
  const r = createRouter();

  r.get("/health", () => ({ ok: true }));

  // LOGIN (all pages)
  r.post("/auth/login", ({ db, body, config }) => login(db, body, config));
  r.get("/users/roles", ({ db }) => listUsersWithRoles(db)); // "Send to" dropdowns (filtered by workflows.js)

  // HOME (dashboard + Edit Campaign dialog + approval / status dialogs)
  r.get("/campaigns", ({ db }) => listCampaigns(db));
  r.patch("/campaigns/:id", ({ db, params, body, me }) => updateCampaign(db, idParam(params.id), body, me));
  r.post("/campaigns/:id/activities", ({ db, params, body, me }) => addCampaignActivity(db, idParam(params.id), body, me));
  r.get("/services", ({ db }) => listActiveServiceCatalog(db));

  // EDITING & GO-LIVE (its own calls: only the columns it shows; only editor / perf activities)
  r.get("/editing-go-live", async ({ db }) => (await listCampaigns(db)).map(toEditingGoLiveRow));
  r.post("/editing-go-live/:id/activities", async ({ db, params, body, me }) =>
    toEditingGoLiveRow(await addCampaignActivity(db, idParam(params.id), body, me, { allowedWorkflows: ["editor", "perf"] })));

  // PIPELINE SUMMARY (one slim row per campaign; the page filters and totals in the browser.
  // /:id = one campaign's statuses + histories for the approval / editor / perf dialogs.
  // Activities from those dialogs use the Home endpoints above.)
  r.get("/pipeline-summary", async ({ db }) => (await listCampaigns(db)).map(toPipelineSummaryRow));
  r.get("/pipeline-summary/:id", async ({ db, params }) => toPipelineDialogCampaign(await getCampaign(db, idParam(params.id))));

  // META ADS PERFORMANCE
  r.get("/meta-ads", ({ db }) => listMetaAds(db));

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
