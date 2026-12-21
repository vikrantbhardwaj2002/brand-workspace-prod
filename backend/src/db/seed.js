// First-run sample data. Loads the records in sampleData.js into the ERD tables
// when the database is empty.
//
// Sign-in accounts created here:
//   admin@yesmadam.com      / admin123   roles: influencer, influencer_lead, admin
//   lead@yesmadam.com       / demo123    roles: influencer_lead
//   editorlead@yesmadam.com / demo123    roles: editor_lead
//   perf@yesmadam.com       / demo123    roles: perf_team
//   <first.last>@yesmadam.com / demo123  every person named in the sample data
//                                         (POCs get "influencer", assigned editors get "editor")
import {
  campaigns as seedCampaigns,
  agencies as seedAgencies,
  metaAdsPerformance as seedMetaAds,
  serviceCatalog as seedServiceCatalog,
  couponOrders as seedCouponOrders,
} from "./sampleData.js";
import { fillSampleAudience } from "./sampleAudience.js";
import { storedPassword } from "../passwords.js";
import { SYNC_CAMPAIGN_FROM_POSTS } from "../services/posts.js";
import { VIDEO_STATUS, APPROVAL_STAGE, APPROVAL_STATUS, POST_STATUS } from "../../../shared/workflows.js";

const SEED_TIME = "2026-01-01T09:00:00+05:30";
const DEMO_PASSWORD = "demo123";
const EDITOR_NAMES = ["Aarav Sharma", "Priya Mehta", "Karan Verma"]; // options in the Edit Campaign dialog

const emailFor = (name) => `${String(name).trim().toLowerCase().replace(/[^a-z0-9]+/g, ".").replace(/^\.|\.$/g, "")}@yesmadam.com`;
const orNull = (value) => (value === "" || value === undefined ? null : value);
const yesNo = (value) => (value === "Yes" ? 1 : value === "No" ? 0 : null);
const addDays = (isoDate, days) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(isoDate ?? ""));
  if (!m) return null;
  return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3] + days)).toISOString().slice(0, 10);
};

// The sample records use the old approval statuses (one gate, then Live). They are moved to the
// stages exactly as migrations/0027_approval_stages.sql moves real data.
const OLD_APPROVAL = {
  "Pending":           [APPROVAL_STAGE.PENDING, APPROVAL_STATUS.PENDING],
  "Sent for approval": [APPROVAL_STAGE.SOFT_APPROVAL, APPROVAL_STATUS.SENT_FOR_APPROVAL],
  "Changes Requested": [APPROVAL_STAGE.SOFT_APPROVAL, APPROVAL_STATUS.CHANGES_REQUESTED],
  "Approved":          [APPROVAL_STAGE.NEGOTIATION, APPROVAL_STATUS.PENDING],
  "Live":              [APPROVAL_STAGE.SHOOT_DRAFT, APPROVAL_STATUS.APPROVED],
  "Rejected":          [APPROVAL_STAGE.SOFT_APPROVAL, APPROVAL_STATUS.DROPPED],
};
const DROPPED_AFTER = { "Approved": APPROVAL_STAGE.NEGOTIATION, "Live": APPROVAL_STAGE.SHOOT_DRAFT, "Sent for approval": APPROVAL_STAGE.SOFT_APPROVAL,
  "Changes Requested": APPROVAL_STAGE.SOFT_APPROVAL, "Rejected": APPROVAL_STAGE.SOFT_APPROVAL };
function newApproval(c) {
  const old = c.approval_status || "Pending";
  if (old !== "Dropped") return OLD_APPROVAL[old] ?? OLD_APPROVAL.Pending;
  const history = c.approval_history ?? [];
  const before = history.slice(0, history.findLastIndex((e) => e.status === "Dropped")).filter((e) => e.status !== "Dropped").at(-1)?.status;
  return [DROPPED_AFTER[before] ?? APPROVAL_STAGE.PENDING, APPROVAL_STATUS.DROPPED];
}

export function seed(db) {
  const audit = (userId, at = SEED_TIME) => [at, userId, at, userId];

  // ── Users and roles ──────────────────────────────────────────────────────
  const insertUser = db.prepare(`INSERT INTO users (name, email, password_hash, is_active, created_at, created_by, modified_at, modified_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`);
  const insertRole = db.prepare(`INSERT OR IGNORE INTO user_roles (user_id, role, created_at, created_by, modified_at, modified_by)
    VALUES (?, ?, ?, ?, ?, ?)`);
  const userIds = new Map(); // lower-case name → id

  const systemId = Number(insertUser.run("System import", "system@yesmadam.com", null, 0, ...audit(null)).lastInsertRowid);
  db.prepare("UPDATE users SET created_by = ?, modified_by = ? WHERE id = ?").run(systemId, systemId, systemId);
  userIds.set("system import", systemId);

  const addUser = (name, { email = emailFor(name), password = DEMO_PASSWORD, roles = [] } = {}) => {
    const key = name.trim().toLowerCase();
    let id = userIds.get(key);
    if (!id) {
      id = Number(insertUser.run(name.trim(), email, storedPassword(password), 1, ...audit(systemId)).lastInsertRowid);
      userIds.set(key, id);
    }
    roles.forEach((role) => insertRole.run(id, role, ...audit(systemId)));
    return id;
  };

  addUser("Workspace Admin", { email: "admin@yesmadam.com", password: "admin123", roles: ["influencer", "influencer_lead", "admin"] });
  addUser("Influencer Lead", { email: "lead@yesmadam.com", roles: ["influencer_lead"] });
  addUser("Editor Lead", { email: "editorlead@yesmadam.com", roles: ["editor_lead"] });
  addUser("Perf Team", { email: "perf@yesmadam.com", roles: ["perf_team"] });
  EDITOR_NAMES.forEach((name) => addUser(name, { roles: ["editor"] }));

  const HISTORY_KEYS = ["approval_history", "video_status_history"];
  for (const c of seedCampaigns) {
    if (c.poc) addUser(c.poc, { roles: ["influencer"] });
    if (c.editor_assigned_to) addUser(c.editor_assigned_to, { roles: ["editor"] });
    [c.created_by, c.modified_by].forEach((n) => n && addUser(n));
    HISTORY_KEYS.forEach((key) => (c[key] ?? []).forEach((e) => e.user && addUser(e.user)));
  }
  const uid = (name) => (name ? userIds.get(String(name).trim().toLowerCase()) ?? systemId : systemId);

  // ── Categories and services (ids as in sampleData.js) ──────────────
  const categoryIds = new Map();
  const insertCategory = db.prepare(`INSERT INTO categories (name, is_active, sort_order, created_at, created_by, modified_at, modified_by)
    VALUES (?, 1, ?, ?, ?, ?, ?)`);
  [...new Set(seedServiceCatalog.map((row) => row.category))].forEach((name, index) => {
    categoryIds.set(name.toLowerCase(), Number(insertCategory.run(name, index + 1, ...audit(systemId)).lastInsertRowid));
  });
  const insertService = db.prepare(`INSERT INTO services (id, category_id, service_name, is_active, sort_order, created_at, created_by, modified_at, modified_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  seedServiceCatalog.forEach((row) => {
    insertService.run(row.id, categoryIds.get(row.category.toLowerCase()), row.service_name, row.is_active ? 1 : 0, row.id, ...audit(systemId));
  });
  const serviceId = (category, service) => {
    if (!category || !service) return null;
    const found = db.prepare(`SELECT s.id FROM services s JOIN categories c ON c.id = s.category_id
      WHERE c.name = ? COLLATE NOCASE AND s.service_name = ? COLLATE NOCASE`).get(category, service);
    return found?.id ?? null;
  };

  // ── Agencies ─────────────────────────────────────────────────────────────
  const insertAgency = db.prepare(`INSERT INTO agencies (agency_name, poc, mobile_number, created_at, created_by, modified_at, modified_by)
    VALUES (?, ?, ?, ?, ?, ?, ?)`);
  seedAgencies.forEach((a) => insertAgency.run(a.agency_name, a.poc ?? "", a.mobile_number ?? "", a.created_at, uid(a.created_by), a.modified_at, uid(a.modified_by)));
  const agencyId = (name) => {
    if (!name || String(name).toLowerCase() === "direct") return null;
    return db.prepare("SELECT id FROM agencies WHERE agency_name = ? COLLATE NOCASE").get(name)?.id ?? null;
  };

  // ── Campaigns and their histories ──────────────────────────
  const insertCampaign = db.prepare(`INSERT INTO influencer_campaigns (
      id, coupon_code, service_id, agency_id, poc_user_id,
      influencer_name, platform, profile_url, follower_count, influencer_mobile, influencer_gender, influencer_language, influencer_city, region, niche,
      influencer_tier, male_audience_pct, female_audience_pct,
      date, live_date, coupon_end_date, content_type, cohort, video_link, ad_rights_days,
      comment_added, influencer_fee, agency_fee, other_cost,
      views, likes, comments, shares, reposts, saves,
      approval_stage, approval_status,
      created_at, created_by, modified_at, modified_by)
    VALUES (${Array(41).fill("?").join(", ")})`);
  const insertHistory = {
    approval_history: db.prepare(`INSERT INTO approval_history (campaign_id, status, stage, sent_to, remarks, created_at, created_by, modified_at, modified_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`),
    ad_video_history: db.prepare(`INSERT INTO ad_video_history (campaign_id, ad_video_id, editor_id, status, sent_to, editor_output_url, meta_ads_code,
        meta_ads_name, per_live_date, remarks, created_at, created_by, modified_at, modified_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`),
  };
  const setSentTo = db.prepare("UPDATE influencer_campaigns SET approval_sent_to = ? WHERE id = ?");
  const insertVideo = db.prepare(`INSERT INTO ad_videos (campaign_id, video_no, video_type, note, editor_id, assigned_by, assigned_date, video_status,
      editor_approval_sent_to, editor_output_url, meta_ads_code, meta_ads_name, per_live_date, created_at, created_by, modified_at, modified_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const leadId = uid("Influencer Lead");
  // Adds one ad video with its history; returns its ads name. A campaign's sample record holds Ad Video 1.
  const addVideo = (c, no, v) => {
    const isDirectSample = v.video_type === "direct";
    const adsName = isDirectSample ? v.ads_name ?? "" : v.ads_name || `${c.influencer_name.replace(/[^\p{L}\p{N}]+/gu, "")}_${c.id}_AV${no}`;
    const editorId = v.editor_assigned_to ? uid(v.editor_assigned_to) : null;
    const status = v.video_status || VIDEO_STATUS.PENDING;
    const steps = v.video_status_history ?? [];
    const adsCode = v.meta_ads_code ?? "";
    const sentTo = steps.filter((e) => e.sent_to).at(-1)?.sent_to;
    const videoId = Number(insertVideo.run(c.id, no, v.video_type ?? "perf_cut", v.editor_assigned_to_remarks ?? "", editorId, editorId ? leadId : null,
      orNull(v.editor_assigned_date), status, sentTo ? uid(sentTo) : null, v.editor_output_url ?? "",
      adsCode, adsName, orNull(v.per_live_date), ...audit(leadId, v.created_at ?? SEED_TIME)).lastInsertRowid);
    for (const e of steps) {
      // Who the editor was at that step: usually today's, unless the lead changed it later.
      const stepEditor = e.editor === undefined ? v.editor_assigned_to : e.editor;
      insertHistory.ad_video_history.run(c.id, videoId, stepEditor ? uid(stepEditor) : null, e.status, e.sent_to ? uid(e.sent_to) : null,
        e.editor_output_url ?? "", e.meta_ads_code ?? "", e.ads_name || adsName, orNull(e.per_live_date),
        e.comment ?? "", ...audit(uid(e.user), e.created_at));
    }
    return adsName;
  };
  const adsNames = new Map(); // campaign id → ads name of its Ad Video 1 (used by the Meta Ads rows)
  // Posts (migrations/0012): Post 1 = the campaign's own platform / profile / live date / numbers,
  // then its extra posts (sampleScenarios.js, EXTRA_POSTS). The campaign's summary columns are
  // recalculated from them at the end, as the server does after every post change.
  // A post with a live date is Live; the campaign's fees go on Post 1 (fees are per post, 0027).
  const insertPost = db.prepare(`INSERT INTO campaign_posts (campaign_id, post_no, platform, post_type, profile_url, follower_count,
      live_date, due_date, video_link, views, likes, comments, shares, reposts, saves, comment_added, post_status,
      influencer_fee, agency_fee, other_cost, created_at, created_by, modified_at, modified_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const addPost = (c, no, p) => insertPost.run(c.id, no, p.platform ?? "", p.post_type ?? "", p.profile_url ?? "", orNull(p.follower_count),
    orNull(p.live_date), orNull(p.due_date), p.video_link ?? "", orNull(p.views), orNull(p.likes), orNull(p.comments), orNull(p.shares), orNull(p.reposts), orNull(p.saves),
    yesNo(p.comment_added), p.live_date ? POST_STATUS.LIVE : POST_STATUS.PENDING,
    no === 1 ? orNull(c.influencer_fee) : null, no === 1 ? orNull(c.agency_fee) : null, no === 1 ? orNull(c.other_cost) : null,
    ...audit(uid(c.created_by), c.created_at ?? SEED_TIME));

  for (const c of seedCampaigns) {
    insertCampaign.run(
      c.id, orNull(c.coupon_code), serviceId(c.category, c.services), agencyId(c.agency_source), c.poc ? uid(c.poc) : null,
      c.influencer_name, c.platform ?? "", c.profile_url ?? "", orNull(c.follower_count), c.influencer_mobile ?? "",
      c.influencer_gender ?? "", c.influencer_language ?? "", c.influencer_city ?? "", c.region ?? "", c.niche ?? "",
      c.influencer_tier ?? "", orNull(c.male_audience_pct), orNull(c.female_audience_pct),
      // Coupon End Date: the record's own (null = open), else 30 days after going live.
      c.date ?? "", orNull(c.live_date), "coupon_end_date" in c ? c.coupon_end_date ?? null : addDays(c.live_date, 30), c.content_type ?? "", c.cohort ?? "",
      c.video_link ?? "", orNull(c.ad_rights_days),
      yesNo(c.comment_added), orNull(c.influencer_fee), orNull(c.agency_fee), orNull(c.other_cost),
      orNull(c.views), orNull(c.likes), orNull(c.comments), orNull(c.shares), orNull(c.reposts), orNull(c.saves),
      ...newApproval(c),
      c.created_at ?? SEED_TIME, uid(c.created_by), c.modified_at ?? SEED_TIME, uid(c.modified_by),
    );
    // The sample steps are steps of the old flow (no stage); a moved campaign gets the same row the migration writes.
    for (const e of c.approval_history ?? []) {
      insertHistory.approval_history.run(c.id, e.status, null, e.sent_to ? uid(e.sent_to) : null, e.comment ?? "", ...audit(uid(e.user), e.created_at));
    }
    const [stage, status] = newApproval(c);
    const old = c.approval_status || "Pending";
    if (old !== "Pending") {
      const at = (c.approval_history ?? []).at(-1)?.created_at ?? c.created_at ?? SEED_TIME;
      insertHistory.approval_history.run(c.id, status, stage, null, `Moved to the new approval flow: ${old} → ${stage} · ${status}`, ...audit(systemId, at));
    }
    if (c.editor_assigned_to || (c.video_status && c.video_status !== VIDEO_STATUS.PENDING)) adsNames.set(c.id, addVideo(c, 1, c));
    (c.extra_ad_videos ?? []).forEach((v) => addVideo(c, v.video_no, v)); // sampleScenarios.js, EXTRA_AD_VIDEOS
    addPost(c, 1, c);
    (c.extra_posts ?? []).forEach((p, i) => addPost(c, i + 2, p));
    // "Send to" on the campaign = the person on its latest "Sent for approval" step (as addCampaignActivity does)
    const lastSentTo = (history) => (history ?? []).filter((e) => e.sent_to).at(-1)?.sent_to;
    const approvalTo = lastSentTo(c.approval_history);
    if (approvalTo) setSentTo.run(uid(approvalTo), c.id);
  }

  db.exec(`${SYNC_CAMPAIGN_FROM_POSTS} WHERE id IN (SELECT campaign_id FROM campaign_posts)`);

  // ── Orders placed with influencer coupon codes: one row per order ──
  const insertOrder = db.prepare(`INSERT INTO orders (coupon_code, order_id, customer_name, user_id, mobile, order_date, booking_date, order_status,
      city, category, payment_source, action_type, reason, feedback, additional_comment, created_at, created_by, modified_at, modified_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  for (const o of seedCouponOrders) {
    insertOrder.run(o.coupon_code, o.order_id, o.customer_name, o.user_id, o.mobile ?? "", o.order_date, o.booking_date, o.order_status,
      o.city ?? "", o.category ?? "", o.payment_source ?? "", o.action_type ?? "", o.reason ?? "", o.feedback ?? "", o.additional_comment ?? "", ...audit(systemId));
  }

  // ── Meta Ads (influencer name, live date and video link come from the campaign) ──
  const insertMeta = db.prepare(`INSERT INTO meta_ads_performance (campaign_id, ads_name, platform, perf_live_date, report_date, funnel, location, ad_format,
      spends, ctr, cpv, cpi, cpr, cpla, hook_pct, hold_pct, vtr25, vtr50, vtr100, created_at, created_by, modified_at, modified_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  seedMetaAds.forEach((r) => insertMeta.run(r.campaign_id, r.ads_name ?? adsNames.get(r.campaign_id) ?? "", r.platform ?? "", orNull(r.perf_live_date),
    orNull(r.report_date), r.funnel ?? "", r.location ?? "", r.ad_format ?? "", r.spends, r.ctr, r.cpv, r.cpi, r.cpr, r.cpla,
    r.hook_pct, r.hold_pct, r.vtr25, r.vtr50, r.vtr100, ...audit(systemId)));

  // ── Sample audience profile + First Cost (Quote), for the Stage 1 view ──
  fillSampleAudience(db);
}
