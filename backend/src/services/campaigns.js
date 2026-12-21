// Campaign business logic: reading campaigns in the shape the UI uses, creating, editing,
// and adding approval activities.
// Editing and perf belong to a campaign's ad videos: see adVideos.js.
//
// Workflow rules (stages, who may move a campaign where, "approved only once") come from
// shared/workflows.js — the SAME file the frontend uses, so the UI and the server
// can never disagree. A real backend must implement those rules too.
import {
  APPROVAL_STATUS, APPROVAL_STAGE, POST_STATUS, VIDEO_STATUS, WORKFLOWS, FIELD_LABELS, canTransition, currentStage, isSendBack,
  currentApprovalStage, approvalLabel, approvalStepFields, checkApprovalActivity, activePosts, readFee,
  canEditStageField, canChangePostList, postActions, canGoLive, checkPostActivity, postLiveCounts, campaignSteps,
} from "../../../shared/workflows.js";
import { badRequest, conflict, forbidden, notFound } from "../http.js";
import { nowIso } from "../db/database.js";
import { costPerRedeemedOrder } from "../../../shared/campaignMetrics.js";
import { normalizeAudienceAge, normalizeTopCities } from "../../../shared/audience.js";
import { normalizeQuote } from "../../../shared/quote.js";
import { agencyIdByName, serviceIdByNames } from "./lookups.js";
import { adVideosByCampaign, adVideoSummary, campaignScope } from "./adVideos.js";
import { assignments, columnList, has, label, placeholders, sendToUserId, toDate } from "./shared.js";
import { campaignDateFilter } from "./dateFilter.js";
import { FEE_FIELDS, earliestLiveDate, postStatements, postsByCampaign, readPostsInput, syncStatement } from "./posts.js";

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

// Approval history of the campaigns in `scope` (see campaignScope): { campaign id: [steps, oldest first] }.
async function loadApprovalHistories(db, scope) {
  const where = campaignScope(scope, "h.campaign_id");
  const rows = await db.all(`
    SELECT h.campaign_id, h.status, h.stage, h.post_id, h.details, h.remarks, h.created_at, u.name AS user_name, st.name AS sent_to_name
    FROM approval_history h
    LEFT JOIN users u  ON u.id  = h.created_by
    LEFT JOIN users st ON st.id = h.sent_to
    WHERE 1 = 1${where.sql} ORDER BY h.created_at, h.id`, ...where.args);
  const byCampaign = {};
  for (const row of rows) {
    (byCampaign[row.campaign_id] ??= []).push({
      user: row.user_name ?? "", comment: row.remarks, status: row.status, created_at: row.created_at, sent_to: row.sent_to_name ?? "",
      stage: row.stage ?? "",            // "" = a step of the old approval flow
      post_id: row.post_id ?? null,      // set on a post's step (went live / dropped / revived)
      details: parseJson(row.details, null),
    });
  }
  return byCampaign;
}

// "Instagram ×2 · YouTube" — what the campaign's posts are, for tables and CSV.
function postsSummary(posts) {
  const counts = new Map();
  for (const p of posts) {
    const name = p.platform || "Not set";
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  return [...counts].map(([name, n]) => (n > 1 ? `${name} ×${n}` : name)).join(" · ");
}

const sum = (...values) => values.reduce((total, v) => total + (Number(v) || 0), 0);
const text = (v) => v ?? "";

// One database row (+ its approval history, ad videos and posts) → the flat campaign object the UI expects.
// platform, profile_url, follower_count, live_date, video_link, views … comment_added are the campaign's
// SUMMARY of its posts (kept in step by posts.js); `posts` has each post's own values.
function toApi(row, approvalHistory = [], adVideos = [], posts = []) {
  return {
    id: row.id,
    date: row.date,
    platform: row.platform,
    poc: text(row.poc_name),
    influencer_name: row.influencer_name,
    region: row.region,
    profile_url: row.profile_url,
    follower_count: row.follower_count,
    influencer_city: row.influencer_city,
    influencer_mobile: row.influencer_mobile,
    influencer_email: row.influencer_email,
    influencer_gender: row.influencer_gender,
    influencer_language: row.influencer_language,
    male_audience_pct: row.male_audience_pct,
    female_audience_pct: row.female_audience_pct,
    audience_age_distribution: parseJson(row.audience_age_distribution, {}),   // { "18-24": 44.7, ... } — see shared/audience.js
    audience_city_distribution: parseJson(row.audience_city_distribution, []),       // [{ city, pct }], biggest first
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
    quoted_cost_breakdown: parseJson(row.quoted_cost_breakdown, { items: [] }), // first quote; CPV is calculated, not stored
    influencer_fee: row.influencer_fee,
    agency_fee: row.agency_fee,
    other_cost: row.other_cost,
    total_cost: sum(row.influencer_fee, row.agency_fee, row.other_cost),
    cost_per_redeemed_order: costPerRedeemedOrder(sum(row.influencer_fee, row.agency_fee, row.other_cost), row.coupons_redeemed),
    ad_rights_days: row.ad_rights_days,
    ...adVideoSummary(adVideos), // the ad video columns of the campaign table
    ad_videos: adVideos,
    posts,
    posts_summary: postsSummary(posts),
    posts_count: posts.length,
    posts_total: postLiveCounts({ posts }).total, // posts that are not Dropped
    posts_live: postLiveCounts({ posts }).live,
    approval_stage: row.approval_stage || APPROVAL_STAGE.PENDING,
    approval_status: row.approval_status,
    script_link: text(row.script_link),
    draft_link: text(row.draft_link),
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

// A JSON column → its value; blank or unreadable → `empty` (the UI always gets an object / array).
function parseJson(textValue, empty) {
  if (!textValue) return empty;
  try { return JSON.parse(textValue) ?? empty; } catch { return empty; }
}

// `query` (optional URLSearchParams): Month / Year filter on the campaign's date — see dateFilter.js.
// Histories and ad videos are read only for the campaigns in that period, and all three reads
// run together (each read is a trip to the database, so one after another was slow).
export async function listCampaigns(db, query) {
  const dates = campaignDateFilter(query);
  const [histories, videos, posts, rows] = await Promise.all([
    loadApprovalHistories(db, dates),
    adVideosByCampaign(db, dates),
    postsByCampaign(db, dates),
    db.all(`${SELECT_CAMPAIGNS} WHERE 1 = 1${dates.sql} ORDER BY c.id`, ...dates.args),
  ]);
  return rows.map((row) => toApi(row, histories[row.id], videos[row.id], posts[row.id]));
}

export async function getCampaign(db, id) {
  const [row, histories, videos, posts] = await Promise.all([
    db.get(`${SELECT_CAMPAIGNS} WHERE c.id = ?`, id),
    loadApprovalHistories(db, id),
    adVideosByCampaign(db, id),
    postsByCampaign(db, id),
  ]);
  if (!row) throw notFound("Campaign not found.");
  return toApi(row, histories[row.id], videos[row.id], posts[row.id]);
}

/* ── Writing: shared field rules ──────────────────────────────────────────── */

// Fields a user may set on create / edit. Everything else the UI sends (statuses, histories,
// computed values, audit fields, poc) is ignored — those are owned by the server.
// Platform, profile, followers, live date, video link, views … comment added and the fees belong to
// the posts (posts.js); the campaign's columns of the same name are only their summary / totals.
const TEXT_FIELDS = ["date", "influencer_name", "influencer_mobile", "influencer_email", "influencer_gender", "influencer_language",
  "influencer_city", "region", "niche", "influencer_tier", "content_type", "cohort",
  "remarks"];
const DATE_FIELDS = ["coupon_end_date"];
const INT_FIELDS = ["ad_rights_days"];
const PCT_FIELDS = ["male_audience_pct", "female_audience_pct"];
const MAX_LENGTH = { influencer_city: 25, influencer_email: 254 };
// Loose check (something@something.something): catches typos, not every invalid address.
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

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
  if (cols.influencer_email && !EMAIL_PATTERN.test(cols.influencer_email)) throw badRequest("Influencer Email is not a valid email address.");
  for (const key of DATE_FIELDS) if (has(input, key)) cols[key] = toDate(key, input[key]);
  for (const key of INT_FIELDS) if (has(input, key)) cols[key] = toNumber(key, input[key], { integer: true });
  for (const key of PCT_FIELDS) if (has(input, key)) cols[key] = toNumber(key, input[key], { max: 100 });
  // Audience profile: checked by shared/audience.js (the form uses the same rules), stored as JSON.
  // First Cost (Quote): shared/quote.js, also stored as JSON.
  for (const [key, normalize] of [["audience_age_distribution", normalizeAudienceAge], ["audience_city_distribution", normalizeTopCities], ["quoted_cost_breakdown", normalizeQuote]]) {
    if (!has(input, key)) continue;
    let value;
    try { value = normalize(input[key]); } catch (err) { throw badRequest(err.message); }
    cols[key] = value === null ? null : JSON.stringify(value);
  }

  if (has(input, "influencer_name") && !cols.influencer_name) throw badRequest("Influencer Name is required.");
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
// live_date is the campaign's: the earliest live date of its posts.
const couponValuesAfter = (current, cols) => Object.fromEntries(["coupon_code", "live_date", "coupon_end_date"]
  .map((key) => [key, (has(cols, key) ? cols[key] : current[key]) || null]));
const touchesCoupon = (cols) => ["coupon_code", "live_date", "coupon_end_date"].some((key) => has(cols, key));
// The new posts' earliest live date, as a coupon field (only when posts are being changed).
const liveDateOf = (posts) => (posts ? { live_date: earliestLiveDate(posts) || null } : {});

/* ── Create ──────────────────────────────────────────────────────────────── */

// POST /campaigns
//   • POC = the signed-in user (whatever the form sends)
//   • approval gets its first "Pending" history row and approval_status is set to match.
//     No ad video yet: the influencer lead adds those after approval (adVideos.js).
//   • coupon rules (see assertCouponRules); audit fields = now / signed-in user
//   • its posts (`posts: [...]`, see posts.js) are added in order; the campaign's summary columns follow them
//   • the campaign, its first history row and its posts are written in one batch (all or nothing)
export async function createCampaign(db, input, me) {
  if (!String(input.influencer_name ?? "").trim()) throw badRequest("Influencer Name is required.");
  const cols = await columnsFromInput(db, input);
  const posts = readPostsInput(input, []) ?? [];
  assertPostRules({}, posts, me.roles); // a new campaign is at Pending: no post is live yet
  await assertCouponRules(db, null, couponValuesAfter({}, { ...cols, ...liveDateOf(posts) }));
  const now = nowIso();

  const record = {
    ...cols,
    poc_user_id: me.id,
    created_at: now, created_by: me.id, modified_at: now, modified_by: me.id,
  };
  record.approval_stage = APPROVAL_STAGE.PENDING;
  record.approval_status = WORKFLOWS.approval.default;
  const statements = [
    [`INSERT INTO influencer_campaigns (${columnList(record)}) VALUES (${placeholders(record)})`, ...Object.values(record)],
  ];
  // The history row needs the new campaign's id. Nothing else can write in the middle of a batch,
  // so the highest campaign id is the one just inserted.
  statements.push([`INSERT INTO approval_history (campaign_id, status, stage, remarks, created_at, created_by, modified_at, modified_by)
    VALUES ((SELECT MAX(id) FROM influencer_campaigns), ?, ?, '', ?, ?, ?, ?)`, WORKFLOWS.approval.default, APPROVAL_STAGE.PENDING, now, me.id, now, me.id]);
  statements.push(...postStatements("(SELECT MAX(id) FROM influencer_campaigns)", [], posts, [], me, now));
  const [inserted] = await db.batch(statements);
  return getCampaign(db, inserted.lastRowId);
}

/* ── Edit ────────────────────────────────────────────────────────────────── */

// What an edit may do to the posts (`campaign` = the campaign now, `{}` when creating; `posts` =
// readPostsInput's result, null = untouched):
//   • Live date and Video link are set when a post goes live (addPostActivity). Only a Live post's
//     can be corrected here, and they cannot be cleared.
//   • the fees can change only while it is the POC's turn at Negotiation or an earlier stage
//     (workflows.js, canEditStageField); admin can always change them.
//   • posts can be added or removed only while the fees can change; a Live post is never removed.
const LIVE_FIELDS = WORKFLOWS.post.LIVE_FIELDS;
const blank = (v) => String(v ?? "").trim();
const money = (v) => (v === null || v === undefined || v === "" ? null : Number(v));
function assertPostRules(campaign, posts, roles) {
  if (!posts) return;
  const before = new Map((campaign.posts ?? []).map((p) => [Number(p.id), p]));
  const kept = new Set(posts.filter((p) => p.id !== null).map((p) => p.id));
  const removed = [...before.values()].filter((p) => !kept.has(Number(p.id)));
  if (removed.some((p) => p.post_status === POST_STATUS.LIVE)) throw badRequest("A live post cannot be removed.");
  if ((removed.length || posts.some((p) => p.id === null)) && !canChangePostList(campaign, roles)) {
    throw badRequest("Posts can be added or removed only while the fees can change (the POC's turn at Negotiation or earlier).");
  }
  posts.forEach((post, index) => {
    const old = post.id === null ? {} : before.get(post.id) ?? {};
    const where = `Post ${index + 1}`;
    if (old.post_status === POST_STATUS.LIVE) {
      if (LIVE_FIELDS.some((f) => !blank(post[f]))) throw badRequest(`${where} is live: its Live date and Video link cannot be cleared.`);
    } else {
      // Not live yet: once the draft is approved, entering both Live date and Video link makes it Live.
      const changed = LIVE_FIELDS.find((f) => blank(post[f]) !== blank(old[f]));
      if (changed) {
        if (!canGoLive(campaign)) throw badRequest(`${where}: ${FIELD_LABELS[changed]} can be entered once the draft is approved.`);
        if (old.post_status === POST_STATUS.DROPPED) throw badRequest(`${where} is dropped: it cannot go live.`);
        if (LIVE_FIELDS.some((f) => !blank(post[f]))) throw badRequest(`${where}: enter both Live date and Video link to make it live.`);
        post.post_status = POST_STATUS.LIVE;
      }
    }
    const fee = FEE_FIELDS.find((f) => money(post[f]) !== money(old[f]));
    if (fee && !canEditStageField(campaign, fee, roles)) {
      throw badRequest(`${where}: the fees can be changed only while it is the POC's turn at Negotiation or earlier.`);
    }
  });
}

// PATCH /campaigns/:id — partial update of the editable fields only.
// Workflow statuses can NOT be changed here; they change only through activities (below),
// which also write the history row.
// `posts: [...]` replaces the campaign's posts (see readPostsInput in posts.js); left out = unchanged.
export async function updateCampaign(db, id, input, me) {
  const current = await getCampaign(db, id); // 404 if missing
  const cols = await columnsFromInput(db, input);
  const posts = readPostsInput(input, current.posts);
  assertPostRules(current, posts, me.roles);
  const couponCols = { ...cols, ...liveDateOf(posts) };
  if (touchesCoupon(couponCols)) await assertCouponRules(db, id, couponValuesAfter(current, couponCols));
  const now = nowIso();
  const record = { ...cols, modified_at: now, modified_by: me.id };
  await db.batch([
    [`UPDATE influencer_campaigns SET ${assignments(record)} WHERE id = ?`, ...Object.values(record), id],
    ...(posts ? postStatements("?", [current.id], posts, current.posts.map((p) => p.id), me, now) : []),
  ]);
  return getCampaign(db, id);
}

/* ── Approval activity ───────────────────────────────────────────────────── */

// POST /campaigns/:id/activities
//   { workflow: "approval", status, comment, sent_to?, script_link?, draft_link?,
//     post_fees?: [{ post_id, influencer_fee, agency_fee, other_cost }] }
// (going live belongs to a post: POST /posts/:id/activities, below;
//  editor / perf steps belong to an ad video: POST /ad-videos/:id/activities, adVideos.js)
//   1. the signed-in user's roles must allow the step from the current stage · status   → else 403
//   2. the same checks as the dialog (workflows.js, checkApprovalActivity): comment, "Send to",
//      and on "Sent for approval" the stage's fields (Negotiation: fees per post; Shoot Aligned &
//      Draft: draft link), "Approved" only once per stage                                  → else 400
//   3. in ONE batch (all or nothing): the history row (with the stage and what was sent), the posts'
//      fees, the campaign's stage · status (+ approval_sent_to, script / draft link) and its totals
//   4. the batch writes only while the stage · status is still the one checked in step 1. If someone
//      else moved the campaign in the meantime, nothing is written                          → 409
export async function addCampaignActivity(db, id, input, me) {
  const key = "approval";
  if (String(input.workflow ?? "") !== key) throw badRequest("Workflow must be approval. The Ad Video Status belongs to an ad video.");
  const campaign = await getCampaign(db, id);
  const to = String(input.status ?? "").trim();
  const comment = String(input.comment ?? "").trim();

  if (!canTransition(campaign, key, to, me.roles)) {
    throw forbidden(`You cannot set "${to}" from "${approvalLabel(campaign)}" with your role.`);
  }
  const fields = approvalStepFields(campaign, to);
  const values = readStageValues(campaign, input, fields);
  let step;
  try {
    step = checkApprovalActivity(campaign, { to, comment, roles: me.roles, sent_to: input.sent_to, values: { ...values.campaign, post_fees: values.postFees } });
  } catch (error) {
    throw badRequest(error.message);
  }

  const sentTo = await sendToUserId(db, key, to, input.sent_to); // null unless this step needs "Send to"
  const now = nowIso();
  const fromStage = currentApprovalStage(campaign);
  const fromStatus = campaign.approval_status;
  const details = stepDetails(campaign, fields, values);
  const history = {
    campaign_id: id, status: to, stage: step.historyStage, remarks: comment, ...(sentTo ? { sent_to: sentTo } : {}),
    ...(details ? { details: JSON.stringify(details) } : {}),
    created_at: now, created_by: me.id, modified_at: now, modified_by: me.id,
  };
  const campaignCols = {
    approval_stage: step.stage, approval_status: step.status, ...(sentTo ? { approval_sent_to: sentTo } : {}),
    ...values.campaign, modified_at: now, modified_by: me.id,
  };
  const stillFrom = "EXISTS (SELECT 1 FROM influencer_campaigns WHERE id = ? AND approval_status IS ? AND approval_stage IS ?)";
  const statements = [
    // INSERT … SELECT … WHERE: the history row is written only while the stage · status is still the checked one
    [`INSERT INTO approval_history (${columnList(history)}) SELECT ${placeholders(history)} WHERE ${stillFrom}`,
      ...Object.values(history), id, fromStatus, fromStage],
  ];
  for (const { post_id: postId, ...fees } of values.postFees) {
    const record = { ...fees, modified_at: now, modified_by: me.id };
    statements.push([`UPDATE campaign_posts SET ${assignments(record)} WHERE id = ? AND campaign_id = ? AND ${stillFrom}`,
      ...Object.values(record), postId, id, id, fromStatus, fromStage]);
  }
  const statusIndex = statements.length;
  statements.push([`UPDATE influencer_campaigns SET ${assignments(campaignCols)} WHERE id = ? AND approval_status IS ? AND approval_stage IS ?`,
    ...Object.values(campaignCols), id, fromStatus, fromStage]);
  if (values.postFees.length) statements.push(syncStatement("?", [id])); // the campaign's fee totals
  const results = await db.batch(statements);
  if (results[statusIndex].changes === 0) throw conflict("Someone else has just changed this campaign. Reload the page and try again.");
  return getCampaign(db, id);
}

const MAX_LINK = 2000;
// The values a step sends for its stage's fields (workflows.js, STAGE_FIELDS):
//   campaign = { script_link } / { draft_link }; postFees = [{ post_id, influencer_fee, … }]
// Only the posts that are not Dropped take fees; a post that is not this campaign's → 400.
function readStageValues(campaign, input, fields) {
  const out = { campaign: {}, postFees: [] };
  for (const field of fields.campaign ?? []) {
    const value = String(input[field] ?? "").trim();
    if (value.length > MAX_LINK) throw badRequest(`${FIELD_LABELS[field]} can be at most ${MAX_LINK} characters.`);
    out.campaign[field] = value;
  }
  if (fields.post) {
    if (has(input, "post_fees") && !Array.isArray(input.post_fees)) throw badRequest("Post fees must be a list.");
    const posts = new Map(campaign.posts.map((p) => [Number(p.id), p]));
    for (const row of input.post_fees ?? []) {
      const post = posts.get(Number(row?.post_id));
      if (!post) throw badRequest("A post in the fees does not belong to this campaign.");
      if (post.post_status === POST_STATUS.DROPPED) continue;
      const fees = {};
      for (const field of fields.post) {
        try {
          fees[field] = readFee(row[field], `Post ${post.post_no}: ${FIELD_LABELS[field]}`);
        } catch (error) {
          throw badRequest(error.message);
        }
      }
      out.postFees.push({ post_id: Number(post.id), ...fees });
    }
  }
  return out;
}

// What a step sent, kept on its history row (details): the links, and every post's fees.
function stepDetails(campaign, fields, values) {
  const details = { ...values.campaign };
  if (fields.post) {
    const given = new Map(values.postFees.map((p) => [p.post_id, p]));
    details.post_fees = activePosts(campaign).map((post) => {
      const fees = given.get(Number(post.id)) ?? post;
      return { post_id: Number(post.id), post_no: post.post_no, ...Object.fromEntries(fields.post.map((f) => [f, fees[f] ?? null])) };
    });
  }
  return Object.keys(details).length ? details : null;
}

/* ── Post activity: a post goes live, is dropped or revived ──────────────── */

// POST /posts/:id/activities   { status: "Live" | "Dropped" | "Pending", comment, live_date?, video_link? }
//   1. the user's roles must allow it (workflows.js, postActions): "Live" by the POC once the
//      campaign's draft is approved, "Dropped" and revive ("Pending") by the influencer lead → else 403 / 400
//   2. "Live" needs the post's Live date + Video link; the coupon rules are checked again with the
//      campaign's new live date (the earliest of its posts)                                  → else 400 / 409
//   3. in ONE batch: the history row (on the campaign's approval history, with the post), the
//      post's status (+ live date, link) and the campaign's summary / fee totals. Written only while
//      the post's status is still the one checked                                             → else 409
export async function addPostActivity(db, postId, input, me) {
  const row = await db.get("SELECT id, campaign_id FROM campaign_posts WHERE id = ?", postId);
  if (!row) throw notFound("Post not found.");
  const campaign = await getCampaign(db, row.campaign_id);
  const post = campaign.posts.find((p) => Number(p.id) === Number(postId));
  const to = String(input.status ?? "").trim();
  const comment = String(input.comment ?? "").trim();
  const isLive = to === POST_STATUS.LIVE;
  const liveDate = isLive ? String(input.live_date ?? "").trim() : "";
  const videoLink = isLive ? String(input.video_link ?? "").trim() : "";

  if (!postActions(post, campaign, me.roles).includes(to)) {
    if (isLive && !canGoLive(campaign)) throw badRequest("Posts can go live once the campaign's draft is approved.");
    throw forbidden(`You cannot set this post to "${to}" from "${post.post_status}" with your role.`);
  }
  try {
    checkPostActivity(post, campaign, { to, comment, roles: me.roles, live_date: liveDate, video_link: videoLink });
  } catch (error) {
    throw badRequest(error.message);
  }
  if (videoLink.length > MAX_LINK) throw badRequest(`Video link can be at most ${MAX_LINK} characters.`);
  if (isLive) {
    toDate("live_date", liveDate);
    const after = campaign.posts.map((p) => (p.id === post.id ? { ...p, live_date: liveDate } : p));
    await assertCouponRules(db, campaign.id, couponValuesAfter(campaign, { live_date: earliestLiveDate(after) || null }));
  }

  const now = nowIso();
  const from = post.post_status;
  const details = { post_no: post.post_no, ...(isLive ? { live_date: liveDate, video_link: videoLink } : {}) };
  const history = {
    campaign_id: campaign.id, post_id: post.id, status: to, stage: currentApprovalStage(campaign), remarks: comment,
    details: JSON.stringify(details), created_at: now, created_by: me.id, modified_at: now, modified_by: me.id,
  };
  const postCols = { post_status: to, ...(isLive ? { live_date: liveDate, video_link: videoLink } : {}), modified_at: now, modified_by: me.id };
  const stillFrom = "(SELECT post_status FROM campaign_posts WHERE id = ?) IS ?";
  const results = await db.batch([
    [`INSERT INTO approval_history (${columnList(history)}) SELECT ${placeholders(history)} WHERE ${stillFrom}`,
      ...Object.values(history), post.id, from],
    [`UPDATE campaign_posts SET ${assignments(postCols)} WHERE id = ? AND post_status IS ?`, ...Object.values(postCols), post.id, from],
    [`UPDATE influencer_campaigns SET modified_at = ?, modified_by = ? WHERE id = ?`, now, me.id, campaign.id],
    syncStatement("?", [campaign.id]),
  ]);
  if (results[1].changes === 0) throw conflict("Someone else has just changed this post. Reload the page and try again.");
  return getCampaign(db, campaign.id);
}

/* ── Editing & Go-Live page ──────────────────────────────────────────────── */

// GET /editing-go-live: one row per AD VIDEO, with the campaign columns that page shows.
// Someone whose only role is editor gets just the videos assigned to them.
const toEditingGoLiveRow = (campaign, video) => ({
  ...video,
  date: campaign.date,
  category: campaign.category,
  content_type: campaign.content_type,
  campaign_cost: campaign.total_cost, // the whole campaign's cost, the same on each of its ad videos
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
// A row that repeats the status (an editor assigned, an Ads Name change) is not a step, so it is not counted.
const sentBack = (key, history) => history.filter((h, i) =>
  h.status !== history[i - 1]?.status && isSendBack(key, history[i - 1]?.status, h.status)).length;

function toPipelineVideo(video) {
  const history = video.video_status_history ?? [];
  // When the current status started: the first row of the latest run of that status.
  const steps = history.filter((h, i) => h.status !== history[i - 1]?.status);
  const lastStepAt = steps.at(-1)?.created_at ?? video.created_at ?? "";
  return {
    id: video.id,
    video_no: video.video_no,
    note: video.note,
    video_status: video.video_status,
    editor_approval_sent_to: video.editor_approval_sent_to,
    editor_assigned_to: video.editor_assigned_to,
    // "Pending" counts from the day the editor was assigned
    status_since: video.video_status === VIDEO_STATUS.PENDING ? video.editor_assigned_date || lastStepAt : lastStepAt,
    sent_back: sentBack("video", history), // Changes Requested + Rejected
    created_at: video.created_at,
  };
}

export function toPipelineSummaryRow(campaign) {
  const approvalHistory = campaignSteps(campaign.approval_history ?? []); // the campaign's own steps, not its posts'
  // When the draft was approved (the last stage): the old flow's "Approved" counts too.
  const approvedStep = approvalHistory.findLast((h) => h.status === APPROVAL_STATUS.APPROVED
    && (h.stage === APPROVAL_STAGE.SHOOT_DRAFT || !h.stage));
  return {
    id: campaign.id,
    influencer_name: campaign.influencer_name,
    date: campaign.date,
    category: campaign.category,
    poc: campaign.poc,
    platform: campaign.platform,
    agency: campaign.agency_source,
    approval_stage: currentApprovalStage(campaign),
    approval_status: currentStage(campaign, "approval"),
    posts_total: campaign.posts_total,
    posts_live: campaign.posts_live,
    approval_sent_to: campaign.approval_sent_to,
    amount: campaign.total_cost,
    approval_since: approvalHistory.at(-1)?.created_at ?? campaign.created_at ?? "",
    approval_sent_back: sentBack("approval", approvalHistory),
    approved_date: approvedStep?.created_at ?? "",
    // Dropped once the draft was approved (Shoot Aligned & Draft · Approved → Dropped)
    dropped_after_approval: currentStage(campaign, "approval") === APPROVAL_STATUS.DROPPED && currentApprovalStage(campaign) === APPROVAL_STAGE.SHOOT_DRAFT,
    ad_videos: campaign.ad_videos.map(toPipelineVideo),
  };
}

// GET /pipeline-summary/:id — what the approval / ad video dialogs need for one campaign
// (statuses, histories, "Send to", stage fields). Still no phone numbers or other personal fields.
export const PIPELINE_DIALOG_FIELDS = [
  "id", "date", "influencer_name", "category", "poc", "content_type",
  "approval_stage", "approval_status", "approval_history", "approval_sent_to", "approval_sent_to_id", "live_date", "video_link", "posts",
  "posts_total", "posts_live", "script_link", "draft_link", "coupon_code",
  "ad_videos", "ad_rights_days", "created_at", "created_by",
];
export const toPipelineDialogCampaign = (campaign) =>
  Object.fromEntries(PIPELINE_DIALOG_FIELDS.map((field) => [field, campaign[field]]));
