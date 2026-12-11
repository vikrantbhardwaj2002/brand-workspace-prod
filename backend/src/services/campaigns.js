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
import { costPerRedeemedOrder } from "../../../shared/campaignMetrics.js";
import { agencyIdByName, serviceIdByNames } from "./lookups.js";
import { adVideosByCampaign, adVideoSummary, campaignScope } from "./adVideos.js";
import { assignments, columnList, has, label, placeholders, sendToUserId, toDate } from "./shared.js";
import { campaignDateFilter } from "./dateFilter.js";
import { PLATFORMS, earliestLiveDate, postStatements, postsByCampaign, readPostsInput, syncStatement } from "./posts.js";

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
    SELECT h.campaign_id, h.status, h.remarks, h.created_at, u.name AS user_name, st.name AS sent_to_name
    FROM approval_history h
    LEFT JOIN users u  ON u.id  = h.created_by
    LEFT JOIN users st ON st.id = h.sent_to
    WHERE 1 = 1${where.sql} ORDER BY h.created_at, h.id`, ...where.args);
  const byCampaign = {};
  for (const row of rows) {
    (byCampaign[row.campaign_id] ??= []).push({
      user: row.user_name ?? "", comment: row.remarks, status: row.status, created_at: row.created_at, sent_to: row.sent_to_name ?? "",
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
    cost_per_redeemed_order: costPerRedeemedOrder(sum(row.influencer_fee, row.agency_fee, row.other_cost), row.coupons_redeemed),
    ad_rights_days: row.ad_rights_days,
    ...adVideoSummary(adVideos), // the ad video columns of the campaign table
    ad_videos: adVideos,
    posts,
    posts_summary: postsSummary(posts),
    posts_count: posts.length,
    posts_live: posts.filter((p) => p.live_date).length,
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
// Platform, profile, followers, live date, video link, views … comment added belong to the posts
// (posts.js); the campaign's columns of the same name are only their summary.
const TEXT_FIELDS = ["date", "influencer_name", "mobile", "gender", "language",
  "city", "region", "niche", "influencer_tier", "content_type", "cohort",
  "remarks"];
const DATE_FIELDS = ["coupon_end_date"];
const INT_FIELDS = ["ad_rights_days"];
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
  await assertCouponRules(db, null, couponValuesAfter({}, { ...cols, ...liveDateOf(posts) }));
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
  statements.push(...postStatements("(SELECT MAX(id) FROM influencer_campaigns)", [], posts, [], me, now));
  const [inserted] = await db.batch(statements);
  return getCampaign(db, inserted.lastRowId);
}

/* ── Edit ────────────────────────────────────────────────────────────────── */

// PATCH /campaigns/:id — partial update of the editable fields only.
// Workflow statuses can NOT be changed here; they change only through activities (below),
// which also write the history row.
// `posts: [...]` replaces the campaign's posts (see readPostsInput in posts.js); left out = unchanged.
export async function updateCampaign(db, id, input, me) {
  const current = await getCampaign(db, id); // 404 if missing
  const cols = await columnsFromInput(db, input);
  const posts = readPostsInput(input, current.posts);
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
  // "Live": the live date + link belong to ONE post: `post_id` when given, otherwise the first post
  // that is not live yet (or Post 1). A campaign with no posts gets Post 1. The coupon rules are
  // checked again with the campaign's new live date (the earliest of its posts).
  const live = requiredFields.includes("live_date") ? livePostWrite(campaign, input, requiredValues) : null;
  if (live) await assertCouponRules(db, id, couponValuesAfter(campaign, { live_date: live.campaignLiveDate || null }));

  const sentTo = await sendToUserId(db, key, to, input.sent_to); // null unless this stage needs "Send to"
  const now = nowIso();
  const from = campaign.approval_status; // the status the checks above were made against
  const history = {
    campaign_id: id, status: to, remarks: comment, ...(sentTo ? { sent_to: sentTo } : {}),
    created_at: now, created_by: me.id, modified_at: now, modified_by: me.id,
  };
  const campaignCols = { approval_status: to, ...(sentTo ? { approval_sent_to: sentTo } : {}), modified_at: now, modified_by: me.id };
  const stillFrom = "(SELECT approval_status FROM influencer_campaigns WHERE id = ?) IS ?";
  const statements = [
    // INSERT … SELECT … WHERE: the history row is written only while the status is still `from`
    [`INSERT INTO approval_history (${columnList(history)}) SELECT ${placeholders(history)}
      WHERE ${stillFrom}`, ...Object.values(history), id, from],
  ];
  if (live) {
    const post = { live_date: live.liveDate, video_link: live.videoLink, modified_at: now, modified_by: me.id };
    if (live.postId !== null) {
      statements.push([`UPDATE campaign_posts SET ${assignments(post)} WHERE id = ? AND campaign_id = ? AND ${stillFrom}`,
        ...Object.values(post), live.postId, id, id, from]);
    } else {
      const full = { campaign_id: id, post_no: 1, platform: PLATFORMS[2], ...post, created_at: now, created_by: me.id };
      statements.push([`INSERT INTO campaign_posts (${columnList(full)}) SELECT ${placeholders(full)} WHERE ${stillFrom}`,
        ...Object.values(full), id, from]);
    }
  }
  const statusIndex = statements.length;
  statements.push([`UPDATE influencer_campaigns SET ${assignments(campaignCols)} WHERE id = ? AND approval_status IS ?`,
    ...Object.values(campaignCols), id, from]);
  if (live) statements.push(syncStatement("?", [id]));
  const results = await db.batch(statements);
  if (results[statusIndex].changes === 0) throw conflict("Someone else has just changed this campaign. Reload the page and try again.");
  return getCampaign(db, id);
}

// Which post an approval "Live" step makes live, and the campaign's live date afterwards.
function livePostWrite(campaign, input, values) {
  const posts = campaign.posts ?? [];
  const wanted = input.post_id === undefined || input.post_id === null || input.post_id === "" ? null : Number(input.post_id);
  const target = wanted !== null ? posts.find((p) => Number(p.id) === wanted) : posts.find((p) => !p.live_date) ?? posts[0];
  if (wanted !== null && !target) throw badRequest("That post does not belong to this campaign.");
  const liveDate = toDate("live_date", values.live_date);
  const videoLink = String(values.video_link ?? "").trim();
  const after = target ? posts.map((p) => (p.id === target.id ? { ...p, live_date: liveDate } : p)) : [{ live_date: liveDate }];
  return { postId: target ? Number(target.id) : null, liveDate, videoLink, campaignLiveDate: earliestLiveDate(after) };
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
    // An Ads Name / Ads Code change adds a row with the same status: it does not restart the wait.
    perf_since: lastStepAt(video.perf_team_history.filter((h, i, all) => h.status !== all[i - 1]?.status)),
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
  "approval_status", "approval_history", "approval_sent_to", "approval_sent_to_id", "live_date", "video_link", "posts",
  "ad_videos", "ad_rights_days", "created_at", "created_by",
];
export const toPipelineDialogCampaign = (campaign) =>
  Object.fromEntries(PIPELINE_DIALOG_FIELDS.map((field) => [field, campaign[field]]));
