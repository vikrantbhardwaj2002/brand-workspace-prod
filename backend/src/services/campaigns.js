// Campaign business logic: reading campaigns in the shape the UI uses, creating, editing,
// and adding workflow activities (approval / editor / perf team).
//
// Workflow rules (stages, who may move a campaign where, "approved only once") come from
// src/utils/workflows.js — the SAME file the frontend uses, so the UI and the server
// can never disagree. A real backend must implement those rules too.
import { WORKFLOWS, canTransition, currentStage, addActivity, sendToRoles } from "../../../src/utils/workflows.js";
import { badRequest, conflict, forbidden, notFound } from "../http.js";
import { transaction, nowIso } from "../db/index.js";
import { agencyIdByName, serviceIdByNames, userIdByName } from "./lookups.js";

export const CAMPAIGN_DURATION_DAYS = 30; // end_date = live_date + 30 days
export const CAMPAIGN_STATUSES = ["Pending", "Locked", "Live", "Rejected", "Dropped"];

// Workflow key (as used by the UI) → history table, the extra columns each step carries,
// and whether the table has a sent_to column ("Send to" person, see workflows.js `sendTo`).
const HISTORY = {
  approval: { table: "approval_history", extras: [], sentTo: true },
  editor: { table: "editor_status_history", extras: ["editor_output_url"], sentTo: true },
  perf: { table: "perf_team_history", extras: ["per_live_date", "ads_name"], sentTo: false },
};

/* ── Reading ──────────────────────────────────────────────────────────────── */

const SELECT_CAMPAIGNS = `
  SELECT c.*,
         s.service_name   AS service_name,
         cat.name         AS category_name,
         a.agency_name    AS agency_name,
         pu.name          AS poc_name,
         eu.name          AS editor_name,
         cu.name          AS created_by_name,
         mu.name          AS modified_by_name,
         ast.name         AS approval_sent_to_name,
         est.name         AS editor_approval_sent_to_name,
         cs.applied       AS coupons_applied,
         cs.orders        AS coupons_redeemed
  FROM influencer_campaigns c
  LEFT JOIN services   s   ON s.id   = c.service_id
  LEFT JOIN categories cat ON cat.id = s.category_id
  LEFT JOIN agencies   a   ON a.id   = c.agency_id
  LEFT JOIN users      pu  ON pu.id  = c.poc_user_id
  LEFT JOIN users      eu  ON eu.id  = c.editor_assigned_to
  LEFT JOIN users      cu  ON cu.id  = c.created_by
  LEFT JOIN users      mu  ON mu.id  = c.modified_by
  LEFT JOIN users      ast ON ast.id = c.approval_sent_to
  LEFT JOIN users      est ON est.id = c.editor_approval_sent_to
  LEFT JOIN (SELECT coupon_code, SUM(coupon_applied) AS applied, SUM(num_of_orders) AS orders
             FROM coupon_sales GROUP BY coupon_code) cs ON cs.coupon_code = c.coupon_code`;

function loadHistories(db, campaignId) {
  const where = campaignId === undefined ? "" : "WHERE h.campaign_id = ?";
  const args = campaignId === undefined ? [] : [campaignId];
  const byCampaign = {};
  for (const [key, { table, extras, sentTo }] of Object.entries(HISTORY)) {
    const extraCols = extras.map((col) => `, h.${col}`).join("");
    const rows = db.prepare(`
      SELECT h.campaign_id, h.status, h.remarks, h.created_at, u.name AS user_name${extraCols}
             ${sentTo ? ", st.name AS sent_to_name" : ""}
      FROM ${table} h LEFT JOIN users u ON u.id = h.created_by
      ${sentTo ? "LEFT JOIN users st ON st.id = h.sent_to" : ""}
      ${where} ORDER BY h.created_at, h.id`).all(...args);
    for (const row of rows) {
      const entry = { user: row.user_name ?? "", comment: row.remarks, status: row.status, created_at: row.created_at };
      extras.forEach((col) => { entry[col] = row[col] ?? ""; });
      if (sentTo) entry.sent_to = row.sent_to_name ?? "";
      ((byCampaign[row.campaign_id] ??= {})[WORKFLOWS[key].historyKey] ??= []).push(entry);
    }
  }
  return byCampaign;
}

const sum = (...values) => values.reduce((total, v) => total + (Number(v) || 0), 0);
const text = (v) => v ?? "";

// One database row (+ its histories) → the flat campaign object the UI expects.
function toApi(row, histories = {}) {
  return {
    id: row.id,
    date: row.date,
    platform: row.platform,
    poc: text(row.poc_name),
    influencer_name: row.influencer_name,
    ads_name: row.ads_name,
    region: row.region,
    profile_url: row.profile_url,
    social_handle: row.social_handle,
    follower_count: row.follower_count,
    city: row.city,
    mobile: row.mobile,
    gender: row.gender,
    language: row.language,
    male_audience_pct: row.male_audience_pct,
    female_audience_pct: row.female_audience_pct,
    niche: row.niche,
    influencer_tier: row.influencer_tier,
    agency_source: row.agency_name ?? "Direct",
    content_type: row.content_type,
    category: text(row.category_name),
    services: text(row.service_name),
    cohort: row.cohort,
    video_link: row.video_link,
    live_date: text(row.live_date),
    end_date: text(row.end_date),
    per_live_date: text(row.per_live_date),
    campaign_status: row.campaign_status,
    coupon_code: text(row.coupon_code),
    comment_added: row.comment_added === 1 ? "Yes" : row.comment_added === 0 ? "No" : "",
    views: row.views,
    likes: row.likes,
    comments: row.comments,
    shares: row.shares,
    reposts: row.reposts,
    saves: row.saves,
    // computed (not stored) — see the note on the ER diagram
    total_engagement: sum(row.likes, row.comments, row.shares, row.reposts, row.saves),
    coupons_applied: row.coupons_applied ?? 0,
    coupons_redeemed: row.coupons_redeemed ?? 0,
    influencer_fee: row.influencer_fee,
    agency_fee: row.agency_fee,
    other_cost: row.other_cost,
    total_cost: sum(row.influencer_fee, row.agency_fee, row.other_cost),
    ad_code: row.ad_code,
    ad_rights_days: row.ad_rights_days,
    editor_assigned_to: text(row.editor_name),
    editor_assigned_date: text(row.editor_assigned_date),
    editor_assigned_to_remarks: row.editor_assigned_to_remarks,
    editor_output_url: row.editor_output_url,
    approval_status: row.approval_status,
    approval_sent_to: text(row.approval_sent_to_name),            // "Send to" person (name) …
    approval_sent_to_id: row.approval_sent_to,                    // … and user id (pre-selects the dropdown)
    editor_status: row.editor_status,
    editor_approval_sent_to: text(row.editor_approval_sent_to_name),
    editor_approval_sent_to_id: row.editor_approval_sent_to,
    perf_team_status: row.perf_team_status,
    approval_history: histories.approval_history ?? [],
    editor_status_history: histories.editor_status_history ?? [],
    perf_team_history: histories.perf_team_history ?? [],
    remarks: row.remarks,
    created_at: row.created_at,
    created_by: text(row.created_by_name),
    modified_at: row.modified_at,
    modified_by: text(row.modified_by_name),
  };
}

export function listCampaigns(db) {
  const histories = loadHistories(db);
  return db.prepare(`${SELECT_CAMPAIGNS} ORDER BY c.id`).all().map((row) => toApi(row, histories[row.id]));
}

export function getCampaign(db, id) {
  const row = db.prepare(`${SELECT_CAMPAIGNS} WHERE c.id = ?`).get(id);
  if (!row) throw notFound("Campaign not found.");
  return toApi(row, loadHistories(db, row.id)[row.id]);
}

/* ── Writing: shared field rules ──────────────────────────────────────────── */

// Fields a user may set on create / edit. Everything else the UI sends (statuses, histories,
// computed values, audit fields, poc) is ignored — those are owned by the server.
const TEXT_FIELDS = ["date", "platform", "influencer_name", "profile_url", "social_handle", "mobile", "gender", "language",
  "city", "region", "niche", "influencer_tier", "content_type", "cohort", "video_link", "ad_code",
  "editor_assigned_to_remarks", "remarks"];
const DATE_FIELDS = ["live_date", "editor_assigned_date"];
const INT_FIELDS = ["follower_count", "ad_rights_days", "views", "likes", "comments", "shares", "reposts", "saves"];
const MONEY_FIELDS = ["influencer_fee", "agency_fee", "other_cost"];
const PCT_FIELDS = ["male_audience_pct", "female_audience_pct"];
const MAX_LENGTH = { city: 25 };

const label = (key) => key.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()).replace("Pct", "%");
const has = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);

function toNumber(key, value, { integer = false, min = 0, max } = {}) {
  if (value === "" || value === null || value === undefined) return null;
  const n = Number(value);
  if (!Number.isFinite(n)) throw badRequest(`${label(key)} must be a number.`);
  if (integer && !Number.isInteger(n)) throw badRequest(`${label(key)} must be a whole number.`);
  if (n < min || (max !== undefined && n > max)) {
    throw badRequest(max === undefined ? `${label(key)} cannot be negative.` : `${label(key)} must be between ${min} and ${max}.`);
  }
  return n;
}

export function addDays(isoDate, days) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(isoDate ?? ""));
  if (!m) return null;
  return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3] + days)).toISOString().slice(0, 10);
}

function toDate(key, value) {
  const v = String(value ?? "").trim();
  if (!v) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || !addDays(v, 0)) throw badRequest(`${label(key)} must be a date (YYYY-MM-DD).`);
  return v;
}

// Turns the UI's campaign object into table columns. Only keys present in `input` are returned,
// so the same function serves create (all fields) and edit (partial update).
function columnsFromInput(db, input) {
  const cols = {};
  for (const key of TEXT_FIELDS) {
    if (!has(input, key)) continue;
    const v = String(input[key] ?? "").trim();
    if (MAX_LENGTH[key] && v.length > MAX_LENGTH[key]) throw badRequest(`${label(key)} can be at most ${MAX_LENGTH[key]} characters.`);
    cols[key] = v;
  }
  for (const key of DATE_FIELDS) if (has(input, key)) cols[key] = toDate(key, input[key]);
  for (const key of INT_FIELDS) if (has(input, key)) cols[key] = toNumber(key, input[key], { integer: true });
  for (const key of MONEY_FIELDS) if (has(input, key)) cols[key] = toNumber(key, input[key]);
  for (const key of PCT_FIELDS) if (has(input, key)) cols[key] = toNumber(key, input[key], { max: 100 });

  if (has(input, "influencer_name") && !cols.influencer_name) throw badRequest("Influencer Name is required.");
  if (has(input, "live_date")) cols.end_date = cols.live_date ? addDays(cols.live_date, CAMPAIGN_DURATION_DAYS) : null;
  if (has(input, "campaign_status")) {
    const v = String(input.campaign_status ?? "").trim() || "Pending";
    if (!CAMPAIGN_STATUSES.includes(v)) throw badRequest(`Campaign Status must be one of: ${CAMPAIGN_STATUSES.join(", ")}.`);
    cols.campaign_status = v;
  }
  if (has(input, "comment_added")) {
    const v = String(input.comment_added ?? "").trim();
    if (v && v !== "Yes" && v !== "No") throw badRequest('Comment Added must be "Yes" or "No".');
    cols.comment_added = v === "Yes" ? 1 : v === "No" ? 0 : null;
  }
  if (has(input, "coupon_code")) cols.coupon_code = String(input.coupon_code ?? "").trim() || null;
  if (has(input, "category") || has(input, "services")) cols.service_id = serviceIdByNames(db, input.category, input.services);
  if (has(input, "agency_source")) cols.agency_id = agencyIdByName(db, input.agency_source);
  if (has(input, "editor_assigned_to")) cols.editor_assigned_to = userIdByName(db, input.editor_assigned_to, "Editor Assigned To");
  return cols;
}

function assertCouponFree(db, couponCode, campaignId = null) {
  if (!couponCode) return;
  const taken = db.prepare("SELECT id FROM influencer_campaigns WHERE coupon_code = ? AND id IS NOT ?").get(couponCode, campaignId);
  if (taken) throw conflict(`Coupon code "${couponCode}" is already used by campaign ${taken.id}.`);
}

/* ── Create ──────────────────────────────────────────────────────────────── */

// POST /campaigns
//   • POC = the signed-in user (whatever the form sends)
//   • campaign_status = "Pending"
//   • approval, editor and perf team each get their first "Pending" history row, and the
//     campaign's approval_status / editor_status / perf_team_status are set to match
//   • end_date = live_date + 30 days; audit fields = now / signed-in user
export function createCampaign(db, input, me) {
  if (!String(input.influencer_name ?? "").trim()) throw badRequest("Influencer Name is required.");
  const cols = columnsFromInput(db, input);
  assertCouponFree(db, cols.coupon_code);
  const now = nowIso();

  const id = transaction(db, () => {
    const record = {
      ...cols,
      poc_user_id: me.id,
      campaign_status: "Pending",
      created_at: now, created_by: me.id, modified_at: now, modified_by: me.id,
    };
    for (const wf of Object.values(WORKFLOWS)) record[wf.statusKey] = wf.default;
    const keys = Object.keys(record);
    const newId = Number(db.prepare(`INSERT INTO influencer_campaigns (${keys.join(", ")}) VALUES (${keys.map(() => "?").join(", ")})`)
      .run(...keys.map((k) => record[k])).lastInsertRowid);

    for (const [key, { table }] of Object.entries(HISTORY)) {
      db.prepare(`INSERT INTO ${table} (campaign_id, status, remarks, created_at, created_by, modified_at, modified_by)
        VALUES (?, ?, '', ?, ?, ?, ?)`).run(newId, WORKFLOWS[key].default, now, me.id, now, me.id);
    }
    return newId;
  });
  return getCampaign(db, id);
}

/* ── Edit ────────────────────────────────────────────────────────────────── */

// PATCH /campaigns/:id — partial update of the editable fields only.
// Workflow statuses can NOT be changed here; they change only through activities (below),
// which also write the history row.
export function updateCampaign(db, id, input, me) {
  getCampaign(db, id); // 404 if missing
  const cols = columnsFromInput(db, input);
  if (has(cols, "coupon_code")) assertCouponFree(db, cols.coupon_code, id);
  const record = { ...cols, modified_at: nowIso(), modified_by: me.id };
  const keys = Object.keys(record);
  db.prepare(`UPDATE influencer_campaigns SET ${keys.map((k) => `${k} = ?`).join(", ")} WHERE id = ?`)
    .run(...keys.map((k) => record[k]), id);
  return getCampaign(db, id);
}

/* ── Workflow activity ───────────────────────────────────────────────────── */

// POST /campaigns/:id/activities   { workflow, status, comment, sent_to?, editor_output_url?, per_live_date?, ads_name? }
//   1. the signed-in user's roles must allow moving from the current stage to `status`  → else 403
//   2. comment is required; "Approved" can only happen once                             → else 400
//   3. stages marked `sendTo` in workflows.js ("Sent for approval"): sent_to (a user id) is required
//      and that user must be active and have one of the stage's roles                   → else 400
//   4. in ONE transaction: insert the history row (who = signed-in user, sent_to) and set the
//      campaign's status column (+ its *_sent_to column, + editor_output_url / per_live_date /
//      ads_name for those workflows)
export function addCampaignActivity(db, id, input, me, { allowedWorkflows = Object.keys(WORKFLOWS) } = {}) {
  const key = String(input.workflow ?? "");
  if (!allowedWorkflows.includes(key)) throw badRequest(`Workflow must be one of: ${allowedWorkflows.join(", ")}.`);
  const wf = WORKFLOWS[key];
  const campaign = getCampaign(db, id);
  const to = String(input.status ?? "").trim();
  const comment = String(input.comment ?? "").trim();

  if (!canTransition(campaign, key, to, me.roles)) {
    throw forbidden(`You cannot set "${to}" from "${currentStage(campaign, key)}" with your role.`);
  }
  try {
    addActivity(campaign, key, { to, comment, user: me.name, roles: me.roles, sent_to: input.sent_to }); // shared rule checks
  } catch (error) {
    throw badRequest(error.message);
  }

  const extras = {};
  for (const col of HISTORY[key].extras) {
    if (!has(input, col)) continue;
    extras[col] = col === "per_live_date" ? toDate(col, input[col]) : String(input[col] ?? "").trim();
  }

  const sentTo = sendToUserId(db, key, to, input.sent_to); // null unless this stage needs "Send to"

  const now = nowIso();
  transaction(db, () => {
    const sentToCols = sentTo ? { sent_to: sentTo } : {};
    const historyCols = ["campaign_id", "status", "remarks", ...Object.keys(sentToCols), ...Object.keys(extras), "created_at", "created_by", "modified_at", "modified_by"];
    db.prepare(`INSERT INTO ${HISTORY[key].table} (${historyCols.join(", ")}) VALUES (${historyCols.map(() => "?").join(", ")})`)
      .run(id, to, comment, ...Object.values(sentToCols), ...Object.values(extras), now, me.id, now, me.id);
    const campaignCols = { [wf.statusKey]: to, ...(sentTo ? { [wf.sentToKey]: sentTo } : {}), ...extras, modified_at: now, modified_by: me.id };
    db.prepare(`UPDATE influencer_campaigns SET ${Object.keys(campaignCols).map((k) => `${k} = ?`).join(", ")} WHERE id = ?`)
      .run(...Object.values(campaignCols), id);
  });
  return getCampaign(db, id);
}

// "Send to" person for stages marked `sendTo` in workflows.js; null for every other stage.
function sendToUserId(db, key, to, value) {
  const roles = sendToRoles(key, to);
  if (!roles) return null;
  const userId = Number(value);
  const user = Number.isInteger(userId)
    ? db.prepare("SELECT id, name, is_active FROM users WHERE id = ?").get(userId)
    : null;
  if (!user || !user.is_active) throw badRequest("Choose an active person to send it to.");
  const userRoles = db.prepare("SELECT role FROM user_roles WHERE user_id = ?").all(user.id).map((r) => r.role);
  if (!userRoles.some((r) => roles.includes(r))) {
    throw badRequest(`${user.name} cannot review this. Choose someone with the role: ${roles.join(", ")}.`);
  }
  return user.id;
}

/* ── Editing & Go-Live page ──────────────────────────────────────────────── */

// GET /editing-go-live returns only the columns that page shows.
export const EDITING_GO_LIVE_FIELDS = [
  "id", "date", "influencer_name", "category", "content_type",
  "editor_assigned_to", "editor_assigned_to_remarks", "editor_assigned_date",
  "editor_status", "editor_status_history", "editor_output_url", "editor_approval_sent_to", "editor_approval_sent_to_id",
  "perf_team_status", "perf_team_history", "per_live_date", "ads_name", "ad_rights_days",
  "created_at", "created_by",
];
export const toEditingGoLiveRow = (campaign) =>
  Object.fromEntries(EDITING_GO_LIVE_FIELDS.map((field) => [field, campaign[field]]));
