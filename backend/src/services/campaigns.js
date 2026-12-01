// Campaign business logic: reading campaigns in the shape the UI uses, creating, editing,
// and adding approval activities.
// Editing and perf belong to a campaign's ad videos: see adVideos.js.
//
// Workflow rules (stages, who may move a campaign where, "approved only once") come from
// shared/workflows.js — the SAME file the frontend uses, so the UI and the server
// can never disagree. A real backend must implement those rules too.
import {
  APPROVAL_STATUS, EDITOR_STATUS, WORKFLOWS, canTransition, currentStage, addActivity, isSendBack, campaignFieldsFor,
} from "../../../shared/workflows.js";
import { badRequest, conflict, forbidden, notFound } from "../http.js";
import { nowIso } from "../db/database.js";
import { agencyIdByName, serviceIdByNames } from "./lookups.js";
import { adVideosByCampaign, adVideoSummary } from "./adVideos.js";
import { assignments, columnList, has, label, placeholders, sendToUserId, toDate } from "./shared.js";
import { campaignDateFilter } from "./dateFilter.js";

/* ── Reading ──────────────────────────────────────────────────────────────── */

// Orders (one row per order) that belong to campaign c: same code (capital/small letters
// ignored), ordered on or after its Live Date and, if it has one, on or before its Coupon End Date.
// A code can be used again by a later campaign, so orders are split by order date, not by code alone.
export const ORDERS_OF_CAMPAIGN = `o.coupon_code = c.coupon_code COLLATE NOCASE
           AND substr(o.order_date, 1, 10) >= c.live_date
           AND (c.coupon_end_date IS NULL OR substr(o.order_date, 1, 10) <= c.coupon_end_date)`;

// An order counts as a redeemed coupon once it is completed. The totals below use SUM (not
// COUNT) so a campaign with no orders shows blank, as before, rather than 0.
export const REDEEMED_ORDER = `UPPER(TRIM(o.order_status)) IN ('ORDER COMPLETED', 'ORDER_COMPLETED', 'ORDER FEEDBACK DONE')`;

const SELECT_CAMPAIGNS = `
  SELECT c.*,
         s.service_name   AS service_name,
         cat.name         AS category_name,
         a.agency_name    AS agency_name,
         pu.name          AS poc_name,
         cu.name          AS created_by_name,
         mu.name          AS modified_by_name,
         ast.name         AS approval_sent_to_name,
         (SELECT SUM(1) FROM orders o WHERE ${ORDERS_OF_CAMPAIGN}) AS coupons_applied,
         (SELECT SUM(CASE WHEN ${REDEEMED_ORDER} THEN 1 ELSE 0 END) FROM orders o WHERE ${ORDERS_OF_CAMPAIGN}) AS coupons_redeemed
  FROM influencer_campaigns c
  LEFT JOIN services   s   ON s.id   = c.service_id
  LEFT JOIN categories cat ON cat.id = s.category_id
  LEFT JOIN agencies   a   ON a.id   = c.agency_id
  LEFT JOIN users      pu  ON pu.id  = c.poc_user_id
  LEFT JOIN users      cu  ON cu.id  = c.created_by
  LEFT JOIN users      mu  ON mu.id  = c.modified_by
  LEFT JOIN users      ast ON ast.id = c.approval_sent_to`;

// Approval history of every campaign (or one): { campaign id: [steps, oldest first] }.
async function loadApprovalHistories(db, campaignId) {
  const where = campaignId === undefined ? "" : "WHERE h.campaign_id = ?";
  const args = campaignId === undefined ? [] : [campaignId];
  const rows = await db.all(`
    SELECT h.campaign_id, h.status, h.remarks, h.created_at, u.name AS user_name, st.name AS sent_to_name
    FROM approval_history h
    LEFT JOIN users u  ON u.id  = h.created_by
    LEFT JOIN users st ON st.id = h.sent_to
    ${where} ORDER BY h.created_at, h.id`, ...args);
  const byCampaign = {};
  for (const row of rows) {
    (byCampaign[row.campaign_id] ??= []).push({
      user: row.user_name ?? "", comment: row.remarks, status: row.status, created_at: row.created_at, sent_to: row.sent_to_name ?? "",
    });
  }
  return byCampaign;
}

const sum = (...values) => values.reduce((total, v) => total + (Number(v) || 0), 0);
const text = (v) => v ?? "";

// One database row (+ its approval history and ad videos) → the flat campaign object the UI expects.
function toApi(row, approvalHistory = [], adVideos = []) {
  return {
    id: row.id,
    date: row.date,
    platform: row.platform,
    poc: text(row.poc_name),
    influencer_name: row.influencer_name,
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
    coupon_end_date: text(row.coupon_end_date),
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
    ...adVideoSummary(adVideos), // the ad video columns of the campaign table
    ad_videos: adVideos,
    approval_status: row.approval_status,
    approval_sent_to: text(row.approval_sent_to_name),            // "Send to" person (name) …
    approval_sent_to_id: row.approval_sent_to,                    // … and user id (pre-selects the dropdown)
    approval_history: approvalHistory,
    remarks: row.remarks,
    created_at: row.created_at,
    created_by: text(row.created_by_name),
    modified_at: row.modified_at,
    modified_by: text(row.modified_by_name),
  };
}

// `query` (optional URLSearchParams): Month / Year filter on the campaign's date — see dateFilter.js.
export async function listCampaigns(db, query) {
  const dates = campaignDateFilter(query);
  const histories = await loadApprovalHistories(db);
  const videos = await adVideosByCampaign(db);
  return (await db.all(`${SELECT_CAMPAIGNS} WHERE 1 = 1${dates.sql} ORDER BY c.id`, ...dates.args)).map((row) => toApi(row, histories[row.id], videos[row.id]));
}

export async function getCampaign(db, id) {
  const row = await db.get(`${SELECT_CAMPAIGNS} WHERE c.id = ?`, id);
  if (!row) throw notFound("Campaign not found.");
  return toApi(row, (await loadApprovalHistories(db, row.id))[row.id], (await adVideosByCampaign(db, row.id))[row.id]);
}

/* ── Writing: shared field rules ──────────────────────────────────────────── */

// Fields a user may set on create / edit. Everything else the UI sends (statuses, histories,
// computed values, audit fields, poc) is ignored — those are owned by the server.
const TEXT_FIELDS = ["date", "platform", "influencer_name", "profile_url", "social_handle", "mobile", "gender", "language",
  "city", "region", "niche", "influencer_tier", "content_type", "cohort", "video_link", "ad_code",
  "remarks"];
const DATE_FIELDS = ["live_date", "coupon_end_date"];
const INT_FIELDS = ["follower_count", "ad_rights_days", "views", "likes", "comments", "shares", "reposts", "saves"];
const MONEY_FIELDS = ["influencer_fee", "agency_fee", "other_cost"];
const PCT_FIELDS = ["male_audience_pct", "female_audience_pct"];
const MAX_LENGTH = { city: 25 };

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

// Turns the UI's campaign object into table columns. Only keys present in `input` are returned,
// so the same function serves create (all fields) and edit (partial update).
async function columnsFromInput(db, input) {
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
  if (has(input, "comment_added")) {
    const v = String(input.comment_added ?? "").trim();
    if (v && v !== "Yes" && v !== "No") throw badRequest('Comment Added must be "Yes" or "No".');
    cols.comment_added = v === "Yes" ? 1 : v === "No" ? 0 : null;
  }
  if (has(input, "coupon_code")) cols.coupon_code = String(input.coupon_code ?? "").trim() || null;
  if (has(input, "category") || has(input, "services")) cols.service_id = await serviceIdByNames(db, input.category, input.services);
  if (has(input, "agency_source")) cols.agency_id = await agencyIdByName(db, input.agency_source);
  return cols;
}

/* ── Coupon rules ────────────────────────────────────────────────────────── */

// A coupon code runs from the campaign's Live Date until its Coupon End Date (blank = still running).
// The same code can be used again, but by only one campaign at a time:
//   • Coupon End Date cannot be before Live Date                                   → 400
//   • a coupon code needs a Live Date                                              → 400
//   • an earlier campaign with the same code must have ended before this Live Date
//     (its Coupon End Date filled in, and before this Live Date)                   → 409
//   • a later campaign with the same code must start after this one ends
//     (so this one needs a Coupon End Date before that later Live Date)            → 409
// Codes are compared ignoring capital/small letters; the campaign being edited is skipped.
// `values` = the campaign's coupon_code, live_date and coupon_end_date after this save.
async function assertCouponRules(db, campaignId, values) {
  const { coupon_code: code, live_date: liveDate, coupon_end_date: endDate } = values;
  if (endDate && liveDate && endDate < liveDate) throw badRequest("Coupon End Date cannot be before Live Date.");
  if (!code) return;
  if (!liveDate) throw badRequest("Live Date is required when a Coupon Code is entered.");

  const others = await db.all(`SELECT id, influencer_name, live_date, coupon_end_date FROM influencer_campaigns
    WHERE coupon_code = ? COLLATE NOCASE AND id IS NOT ? ORDER BY live_date, id`, code, campaignId);
  for (const other of others) {
    const who = `campaign ${other.id} (${other.influencer_name})`;
    const startsLater = Boolean(other.live_date) && other.live_date > liveDate;
    if (!startsLater) {
      if (!other.coupon_end_date) {
        throw conflict(`Coupon ${code} is still open on ${who}. Enter its Coupon End Date first.`);
      }
      if (liveDate <= other.coupon_end_date) {
        throw conflict(`Coupon ${code} is used by ${who} until ${other.coupon_end_date}. Use a Live Date after that date.`);
      }
    } else if (!endDate || endDate >= other.live_date) {
      throw conflict(`Coupon ${code} is used again by ${who} from ${other.live_date}. Set this campaign's Coupon End Date before that date.`);
    }
  }
}

// The coupon fields after an edit: the edited value where given, otherwise the saved one.
const couponValuesAfter = (current, cols) => Object.fromEntries(["coupon_code", "live_date", "coupon_end_date"]
  .map((key) => [key, (has(cols, key) ? cols[key] : current[key]) || null]));
const touchesCoupon = (cols) => ["coupon_code", "live_date", "coupon_end_date"].some((key) => has(cols, key));

/* ── Create ──────────────────────────────────────────────────────────────── */

// POST /campaigns
//   • POC = the signed-in user (whatever the form sends)
//   • approval gets its first "Pending" history row and approval_status is set to match.
//     No ad video yet: the influencer lead adds those after approval (adVideos.js).
//   • coupon rules (see assertCouponRules); audit fields = now / signed-in user
//   • the campaign and its first history rows are written in one batch (all or nothing)
export async function createCampaign(db, input, me) {
  if (!String(input.influencer_name ?? "").trim()) throw badRequest("Influencer Name is required.");
  const cols = await columnsFromInput(db, input);
  await assertCouponRules(db, null, couponValuesAfter({}, cols));
  const now = nowIso();

  const record = {
    ...cols,
    poc_user_id: me.id,
    created_at: now, created_by: me.id, modified_at: now, modified_by: me.id,
  };
  record.approval_status = WORKFLOWS.approval.default;
  const statements = [
    [`INSERT INTO influencer_campaigns (${columnList(record)}) VALUES (${placeholders(record)})`, ...Object.values(record)],
  ];
  // The history row needs the new campaign's id. Nothing else can write in the middle of a batch,
  // so the highest campaign id is the one just inserted.
  statements.push([`INSERT INTO approval_history (campaign_id, status, remarks, created_at, created_by, modified_at, modified_by)
    VALUES ((SELECT MAX(id) FROM influencer_campaigns), ?, '', ?, ?, ?, ?)`, WORKFLOWS.approval.default, now, me.id, now, me.id]);
  const [inserted] = await db.batch(statements);
  return getCampaign(db, inserted.lastRowId);
}

/* ── Edit ────────────────────────────────────────────────────────────────── */

// PATCH /campaigns/:id — partial update of the editable fields only.
// Workflow statuses can NOT be changed here; they change only through activities (below),
// which also write the history row.
export async function updateCampaign(db, id, input, me) {
  const current = await getCampaign(db, id); // 404 if missing
  const cols = await columnsFromInput(db, input);
  if (touchesCoupon(cols)) await assertCouponRules(db, id, couponValuesAfter(current, cols));
  const record = { ...cols, modified_at: nowIso(), modified_by: me.id };
  await db.run(`UPDATE influencer_campaigns SET ${assignments(record)} WHERE id = ?`, ...Object.values(record), id);
  return getCampaign(db, id);
}

/* ── Approval activity ───────────────────────────────────────────────────── */

// POST /campaigns/:id/activities   { workflow: "approval", status, comment, sent_to?, live_date?, video_link? }
// (editor / perf steps belong to an ad video: POST /ad-videos/:id/activities, adVideos.js)
//   1. the signed-in user's roles must allow moving from the current stage to `status`  → else 403
//   2. comment is required; "Approved" can only happen once                             → else 400
//   3. stages with `fields: ["sent_to"]` in workflows.js ("Sent for approval"): sent_to (a user id) is required
//      and that user must be active and have one of the stage's roles                   → else 400
//      other stage `fields` ("Live": live_date + video_link) are required
//      and valid; they are saved on the campaign in the same batch (coupon rules apply)  → else 400/409
//   4. in ONE batch (all or nothing): insert the history row (who = signed-in user, sent_to) and set
//      approval_status (+ approval_sent_to)
//   5. the batch writes only while the status is still the one checked in step 1. If someone else
//      moved the campaign in the meantime, nothing is written                                → 409
export async function addCampaignActivity(db, id, input, me) {
  const key = "approval";
  if (String(input.workflow ?? "") !== key) throw badRequest("Workflow must be approval. Editor and perf steps belong to an ad video.");
  const campaign = await getCampaign(db, id);
  const to = String(input.status ?? "").trim();
  const comment = String(input.comment ?? "").trim();

  if (!canTransition(campaign, key, to, me.roles)) {
    throw forbidden(`You cannot set "${to}" from "${currentStage(campaign, key)}" with your role.`);
  }
  const requiredFields = campaignFieldsFor(key, to); // "Live" → live_date, video_link ("sent_to" is handled below)
  const requiredValues = Object.fromEntries(requiredFields.map((f) => [f, input[f]]));
  try {
    addActivity(campaign, key, { to, comment, user: me.name, roles: me.roles, sent_to: input.sent_to, ...requiredValues }); // shared rule checks
  } catch (error) {
    throw badRequest(error.message);
  }
  // Stage fields are saved on the campaign with the step; same rules as Edit Campaign
  // (live_date must be YYYY-MM-DD, and the coupon rules are checked again with the new Live Date).
  const stageCols = requiredFields.length ? await columnsFromInput(db, requiredValues) : {};
  if (touchesCoupon(stageCols)) await assertCouponRules(db, id, couponValuesAfter(campaign, stageCols));

  const sentTo = await sendToUserId(db, key, to, input.sent_to); // null unless this stage needs "Send to"
  const now = nowIso();
  const from = campaign.approval_status; // the status the checks above were made against
  const history = {
    campaign_id: id, status: to, remarks: comment, ...(sentTo ? { sent_to: sentTo } : {}),
    created_at: now, created_by: me.id, modified_at: now, modified_by: me.id,
  };
  const campaignCols = { approval_status: to, ...(sentTo ? { approval_sent_to: sentTo } : {}), ...stageCols, modified_at: now, modified_by: me.id };
  const results = await db.batch([
    // INSERT … SELECT … WHERE: the history row is written only while the status is still `from`
    [`INSERT INTO approval_history (${columnList(history)}) SELECT ${placeholders(history)}
      WHERE (SELECT approval_status FROM influencer_campaigns WHERE id = ?) IS ?`, ...Object.values(history), id, from],
    [`UPDATE influencer_campaigns SET ${assignments(campaignCols)} WHERE id = ? AND approval_status IS ?`,
      ...Object.values(campaignCols), id, from],
  ]);
  if (results[1].changes === 0) throw conflict("Someone else has just changed this campaign. Reload the page and try again.");
  return getCampaign(db, id);
}

/* ── Editing & Go-Live page ──────────────────────────────────────────────── */

// GET /editing-go-live: one row per AD VIDEO, with the campaign columns that page shows.
// Someone whose only role is editor gets just the videos assigned to them.
const toEditingGoLiveRow = (campaign, video) => ({
  ...video,
  date: campaign.date,
  category: campaign.category,
  content_type: campaign.content_type,
  live_date: campaign.live_date, // the influencer's post; ad rights run from it
  ad_rights_days: campaign.ad_rights_days,
});
export async function listEditingGoLive(db, query, me) {
  const editorOnly = me.roles.length === 1 && me.roles[0] === "editor";
  return (await listCampaigns(db, query))
    .flatMap((c) => c.ad_videos.map((v) => toEditingGoLiveRow(c, v)))
    .filter((row) => !editorOnly || row.editor_assigned_to_id === me.id);
}

/* ── Pipeline Summary page ───────────────────────────────────────────────── */

// GET /pipeline-summary returns ONE slim row per campaign (no histories, no personal fields) with its
// ad videos in `ad_videos`. The page filters and totals in the browser. "Since" dates and "times sent
// back" are worked out here from the histories, so the page never needs them.
// A row that repeats the status (the editor was changed) is not a step, so it is not counted.
const sentBack = (key, history) => history.filter((h, i) =>
  h.status !== history[i - 1]?.status && isSendBack(key, history[i - 1]?.status, h.status)).length;

function toPipelineVideo(video) {
  const lastStepAt = (history) => history.at(-1)?.created_at ?? video.created_at ?? "";
  return {
    id: video.id,
    video_no: video.video_no,
    note: video.note,
    editor_status: video.editor_status,
    perf_team_status: video.perf_team_status,
    editor_approval_sent_to: video.editor_approval_sent_to,
    editor_assigned_to: video.editor_assigned_to,
    // when the current step started; "Pending" counts from the day the editor was assigned
    editor_since: video.editor_status === EDITOR_STATUS.PENDING
      ? video.editor_assigned_date || lastStepAt(video.editor_status_history)
      : lastStepAt(video.editor_status_history),
    perf_since: lastStepAt(video.perf_team_history),
    editor_sent_back: sentBack("editor", video.editor_status_history),
    perf_sent_back: sentBack("perf", video.perf_team_history),
    created_at: video.created_at,
  };
}

export function toPipelineSummaryRow(campaign) {
  const approvalHistory = campaign.approval_history ?? [];
  const approvedStep = approvalHistory.find((h) => h.status === APPROVAL_STATUS.APPROVED);
  return {
    id: campaign.id,
    influencer_name: campaign.influencer_name,
    date: campaign.date,
    category: campaign.category,
    poc: campaign.poc,
    platform: campaign.platform,
    agency: campaign.agency_source,
    approval_status: currentStage(campaign, "approval"),
    approval_sent_to: campaign.approval_sent_to,
    amount: campaign.total_cost,
    approval_since: approvalHistory.at(-1)?.created_at ?? campaign.created_at ?? "",
    approval_sent_back: sentBack("approval", approvalHistory),
    approved_date: approvedStep?.created_at ?? "",
    dropped_after_approval: currentStage(campaign, "approval") === APPROVAL_STATUS.DROPPED && Boolean(approvedStep),
    ad_videos: campaign.ad_videos.map(toPipelineVideo),
  };
}

// GET /pipeline-summary/:id — what the approval / ad video dialogs need for one campaign
// (statuses, histories, "Send to", stage fields). Still no phone numbers or other personal fields.
export const PIPELINE_DIALOG_FIELDS = [
  "id", "date", "influencer_name", "category", "poc", "content_type",
  "approval_status", "approval_history", "approval_sent_to", "approval_sent_to_id", "live_date", "video_link",
  "ad_videos", "ad_rights_days", "created_at", "created_by",
];
export const toPipelineDialogCampaign = (campaign) =>
  Object.fromEntries(PIPELINE_DIALOG_FIELDS.map((field) => [field, campaign[field]]));
