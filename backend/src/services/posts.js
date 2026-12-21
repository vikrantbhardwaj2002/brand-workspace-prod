// Campaign posts: the influencer's posts under one campaign (one deal, one cost), e.g. an Instagram
// reel + an Instagram story + a YouTube video. See migrations/0012_campaign_posts.sql.
//
// The campaign row keeps a SUMMARY of its posts (platforms, earliest live date, total views …),
// recalculated by SYNC_CAMPAIGN_FROM_POSTS in the same batch as every post change. Reports, coupon
// rules and the other pages therefore keep reading the campaign's columns as before.
import { badRequest } from "../http.js";
import { columnList, has, label, placeholders, assignments, toDate } from "./shared.js";
import { campaignScope } from "./adVideos.js";

// The post fields a user may set, and how each is read. post_status is not one of them: it changes
// only through a post step (addPostActivity below).
const TEXT = ["platform", "post_type", "profile_url", "video_link"];
const INTS = ["follower_count", "views", "likes", "comments", "shares", "reposts", "saves"];
// The fees are per post (migrations/0027); the campaign's fee columns are their totals.
export const FEE_FIELDS = ["influencer_fee", "agency_fee", "other_cost"];
// Fields that used to be the campaign's own and are now a post's. Sent at the top level of a campaign
// (old callers, no `posts` list), they go to Post 1.
export const POST_FIELDS = [...TEXT, ...INTS, ...FEE_FIELDS, "live_date", "due_date", "comment_added"];
// Fields that never were the campaign's own (so old top-level callers cannot send them).
const NEW_POST_FIELDS = ["post_type", "due_date"];
const LEGACY_FIELDS = POST_FIELDS.filter((f) => !NEW_POST_FIELDS.includes(f));

export const PLATFORMS = ["Instagram", "YouTube", "Others"];
const MAX_POSTS = 20;

/* ── Reading ──────────────────────────────────────────────────────────────── */

export function postToApi(row) {
  return {
    id: row.id,
    post_no: row.post_no,
    platform: row.platform,
    post_type: row.post_type,
    profile_url: row.profile_url,
    follower_count: row.follower_count,
    live_date: row.live_date ?? "",
    due_date: row.due_date ?? "", // agreed publish date (migrations/0013); "" = none
    video_link: row.video_link,
    views: row.views,
    likes: row.likes,
    comments: row.comments,
    shares: row.shares,
    reposts: row.reposts,
    saves: row.saves,
    comment_added: row.comment_added === 1 ? "Yes" : row.comment_added === 0 ? "No" : "",
    total_engagement: [row.likes, row.comments, row.shares, row.reposts, row.saves].reduce((t, v) => t + (Number(v) || 0), 0),
    post_status: row.post_status || "Pending",
    influencer_fee: row.influencer_fee,
    agency_fee: row.agency_fee,
    other_cost: row.other_cost,
    total_cost: FEE_FIELDS.reduce((t, key) => t + (Number(row[key]) || 0), 0),
  };
}

// { campaign id: [its posts, Post 1 first] } for the campaigns in `scope` (see campaignScope in adVideos.js).
export async function postsByCampaign(db, scope) {
  const where = campaignScope(scope, "p.campaign_id");
  const rows = await db.all(`SELECT p.* FROM campaign_posts p WHERE 1 = 1${where.sql} ORDER BY p.campaign_id, p.post_no, p.id`, ...where.args);
  const byCampaign = {};
  for (const row of rows) (byCampaign[row.campaign_id] ??= []).push(postToApi(row));
  return byCampaign;
}

/* ── Input ────────────────────────────────────────────────────────────────── */

function toMoney(key, value, where) {
  if (value === "" || value === null || value === undefined) return null;
  const n = Number(value);
  if (!Number.isFinite(n)) throw badRequest(`${where}: ${label(key)} must be a number.`);
  if (n < 0) throw badRequest(`${where}: ${label(key)} cannot be negative.`);
  return n;
}

function toInt(key, value, where) {
  if (value === "" || value === null || value === undefined) return null;
  const n = Number(value);
  if (!Number.isInteger(n)) throw badRequest(`${where}: ${label(key)} must be a whole number.`);
  if (n < 0) throw badRequest(`${where}: ${label(key)} cannot be negative.`);
  return n;
}

// One post from the UI → its columns (every field; a missing one is blank).
// Platform is required for a new post; an existing one (e.g. moved from an old campaign with no
// platform) can still be saved without one, so editing other fields is never blocked by old data.
function postColumns(input, index, { isNew = true } = {}) {
  const where = `Post ${index + 1}`;
  const cols = {};
  for (const key of TEXT) cols[key] = String(input?.[key] ?? "").trim();
  for (const key of INTS) cols[key] = toInt(key, input?.[key], where);
  for (const key of FEE_FIELDS) cols[key] = toMoney(key, input?.[key], where);
  try {
    cols.live_date = toDate("live_date", input?.live_date);
    cols.due_date = toDate("due_date", input?.due_date);
  } catch (error) {
    throw badRequest(`${where}: ${error.message}`);
  }
  const comment = String(input?.comment_added ?? "").trim();
  if (comment && comment !== "Yes" && comment !== "No") throw badRequest(`${where}: Comment Added must be "Yes" or "No".`);
  cols.comment_added = comment === "Yes" ? 1 : comment === "No" ? 0 : null;
  if (isNew && !cols.platform) throw badRequest(`${where}: Platform is required.`);
  return cols;
}

// The posts a create / edit asks for, or null when it does not touch posts.
//   • `posts: [...]`          the whole list, in order (a post with an `id` is kept and updated,
//                             one without is added, an existing post left out is removed)
//   • old top-level fields    (platform, live_date, views … with no `posts`) change Post 1
// `current` = the campaign's posts now ([] when creating).
export function readPostsInput(input, current = []) {
  if (has(input, "posts")) {
    if (!Array.isArray(input.posts)) throw badRequest("Posts must be a list.");
    if (input.posts.length > MAX_POSTS) throw badRequest(`A campaign can have at most ${MAX_POSTS} posts.`);
    const known = new Set(current.map((p) => Number(p.id)));
    const seen = new Set();
    return input.posts.map((post, index) => {
      const id = post?.id === undefined || post?.id === null || post?.id === "" ? null : Number(post.id);
      if (id !== null) {
        if (!known.has(id)) throw badRequest(`Post ${index + 1} does not belong to this campaign.`);
        if (seen.has(id)) throw badRequest(`Post ${index + 1} is listed twice.`);
        seen.add(id);
      }
      return { id, ...postColumns(post, index, { isNew: id === null }) };
    });
  }
  const legacy = LEGACY_FIELDS.filter((key) => has(input, key));
  if (!legacy.length) return null;
  const first = current[0];
  const merged = { ...(first ?? {}), ...Object.fromEntries(legacy.map((key) => [key, input[key]])) };
  if (!String(merged.platform ?? "").trim()) merged.platform = PLATFORMS[2]; // old callers may not send one
  return [
    { id: first ? Number(first.id) : null, ...postColumns(merged, 0, { isNew: !first }) },
    ...current.slice(1).map((p, i) => ({ id: Number(p.id), ...postColumns(p, i + 1, { isNew: false }) })),
  ];
}

// The earliest live date among posts ("" when none is live): the campaign's live date.
export const earliestLiveDate = (posts) => posts.map((p) => p.live_date).filter(Boolean).sort()[0] ?? "";

/* ── Writing ──────────────────────────────────────────────────────────────── */

// Statements that make campaign `idSql` (an SQL expression, with `idArgs`) have exactly `posts`, in
// that order. `existingIds` = the ids it has now. Ends with the summary sync.
export function postStatements(idSql, idArgs, posts, existingIds, me, now) {
  const statements = [];
  const keep = posts.filter((p) => p.id !== null).map((p) => p.id);
  const removed = existingIds.map(Number).filter((id) => !keep.includes(id));
  if (removed.length) {
    statements.push([`DELETE FROM campaign_posts WHERE campaign_id = ${idSql} AND id IN (${removed.map(() => "?").join(", ")})`, ...idArgs, ...removed]);
  }
  posts.forEach(({ id, ...cols }, index) => {
    const record = { ...cols, post_no: index + 1, modified_at: now, modified_by: me.id };
    if (id !== null) {
      statements.push([`UPDATE campaign_posts SET ${assignments(record)} WHERE id = ? AND campaign_id = ${idSql}`, ...Object.values(record), id, ...idArgs]);
    } else {
      const full = { ...record, created_at: now, created_by: me.id };
      statements.push([`INSERT INTO campaign_posts (campaign_id, ${columnList(full)}) VALUES (${idSql}, ${placeholders(full)})`, ...idArgs, ...Object.values(full)]);
    }
  });
  statements.push(syncStatement(idSql, idArgs));
  return statements;
}

// Recalculates the campaign's summary columns from its posts (see the migration's header).
// The fees are the totals of the posts that are not Dropped (migrations/0027).
const OF_CAMPAIGN = "FROM campaign_posts p WHERE p.campaign_id = influencer_campaigns.id";
const OF_ACTIVE = `${OF_CAMPAIGN} AND p.post_status <> 'Dropped'`;
export const SYNC_CAMPAIGN_FROM_POSTS = `UPDATE influencer_campaigns SET
  platform       = COALESCE((SELECT group_concat(DISTINCT p.platform) ${OF_CAMPAIGN} AND p.platform <> ''), ''),
  profile_url    = COALESCE((SELECT p.profile_url ${OF_CAMPAIGN} AND p.profile_url <> '' ORDER BY p.post_no LIMIT 1), ''),
  follower_count = (SELECT MAX(p.follower_count) ${OF_CAMPAIGN}),
  live_date      = (SELECT MIN(p.live_date) ${OF_CAMPAIGN} AND p.live_date IS NOT NULL AND p.live_date <> ''),
  video_link     = COALESCE((SELECT p.video_link ${OF_CAMPAIGN} AND p.video_link <> ''
                     ORDER BY (p.live_date IS NULL OR p.live_date = ''), p.live_date, p.post_no LIMIT 1), ''),
  views          = (SELECT SUM(p.views) ${OF_CAMPAIGN}),
  likes          = (SELECT SUM(p.likes) ${OF_CAMPAIGN}),
  comments       = (SELECT SUM(p.comments) ${OF_CAMPAIGN}),
  shares         = (SELECT SUM(p.shares) ${OF_CAMPAIGN}),
  reposts        = (SELECT SUM(p.reposts) ${OF_CAMPAIGN}),
  saves          = (SELECT SUM(p.saves) ${OF_CAMPAIGN}),
  comment_added  = (SELECT MAX(p.comment_added) ${OF_CAMPAIGN}),
  influencer_fee = (SELECT SUM(p.influencer_fee) ${OF_ACTIVE}),
  agency_fee     = (SELECT SUM(p.agency_fee) ${OF_ACTIVE}),
  other_cost     = (SELECT SUM(p.other_cost) ${OF_ACTIVE})`;
export const syncStatement = (idSql, idArgs) => [`${SYNC_CAMPAIGN_FROM_POSTS} WHERE id = ${idSql}`, ...idArgs];
