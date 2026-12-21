// Ad Videos: the ads the perf team runs in Meta for a campaign. A campaign has as many as needed (or none).
// Each has a type (workflows.js AD_VIDEO_TYPE) and ONE Ad Video Status (WORKFLOWS.video), with its activity
// history in ad_video_history:
//   Perf cut  our editor makes a new cut, the influencer lead approves it, the perf team puts it live.
//   Direct    the influencer's own post runs by its Meta Ads Code: no editor, it starts at Sent for performance.
import {
  VIDEO_STATUS, WORKFLOWS, ADS_FIELD_MAX, isApproved, isCampaignActiveStatus, currentStage, addActivity, stageFieldsFor, canManageAdVideos,
  nextVideoStages, adVideoCounts, checkAdsDetails, isAdVideoLocked, AD_VIDEO_TYPE, isDirectAdVideo,
  adVideoFieldsUserCanEdit, videoSourceFieldFor, checkVideoSource,
} from "../../../shared/workflows.js";
import { badRequest, conflict, forbidden, notFound } from "../http.js";
import { nowIso } from "../db/database.js";
import { assignments, columnList, has, placeholders, sendToUserId, toDate } from "./shared.js";
import { sendMail } from "./mail.js";

// "Request to Live" email (mail.js, template sentForPerformance) when an ad video becomes "Sent for performance".
// Who gets it depends on the campaign's category, written as in Categories & Services. Keys ignore capitals and
// spaces at either end ("beauty", "Beauty " and "BEAUTY" are the same; so are "default" and "Default").
// A category that is not listed uses "default". Empty `to` = nothing is sent (logged as "not sent").
// The campaign's POC is always added to CC. A change here goes live with a backend deploy.
const DEFAULT_RECIPIENTS_KEY = "default";
const REQUEST_TO_LIVE_RECIPIENTS_BY_CATEGORY = {
  "default": { to: ["vikrant.bhardwaj@yesmadam.com"], cc: ["vikrant.bhardwaj@yesmadam.com"] },
  "Beauty": { to: ["vikrant.bhardwaj@yesmadam.com"], cc: ["vikrant.bhardwaj@yesmadam.com"] },
};

const caseInsensitiveKey = (key) => String(key ?? "").trim().toLowerCase();
const RECIPIENTS_BY_CASE_INSENSITIVE_CATEGORY = Object.fromEntries(
  Object.entries(REQUEST_TO_LIVE_RECIPIENTS_BY_CATEGORY).map(([category, recipients]) => [caseInsensitiveKey(category), recipients]),
);
const NO_RECIPIENTS = { to: [], cc: [] };

function requestToLiveRecipientsFor(categoryName) {
  return RECIPIENTS_BY_CASE_INSENSITIVE_CATEGORY[caseInsensitiveKey(categoryName)]
    ?? RECIPIENTS_BY_CASE_INSENSITIVE_CATEGORY[caseInsensitiveKey(DEFAULT_RECIPIENTS_KEY)]
    ?? NO_RECIPIENTS;
}

async function campaignCategoryAndPocEmail(db, campaignId) {
  const row = await db.get(`SELECT cat.name AS category_name, poc.email AS poc_email FROM influencer_campaigns c
    LEFT JOIN services s ON s.id = c.service_id LEFT JOIN categories cat ON cat.id = s.category_id
    LEFT JOIN users poc ON poc.id = c.poc_user_id
    WHERE c.id = ?`, campaignId);
  return { categoryName: row?.category_name ?? "", pocEmail: row?.poc_email ?? "" };
}

const WORKFLOW = "video"; // WORKFLOWS.video: the Ad Video Status
const MAX_NOTE = 200;

/* ── Reading ──────────────────────────────────────────────────────────────── */

const SELECT_VIDEOS = `
  SELECT v.*, c.influencer_name, c.approval_status AS campaign_approval_status, eu.name AS editor_name, au.name AS assigned_by_name,
         est.name AS sent_to_name, cu.name AS created_by_name
  FROM ad_videos v
  JOIN influencer_campaigns c ON c.id = v.campaign_id
  LEFT JOIN users eu  ON eu.id  = v.editor_id
  LEFT JOIN users au  ON au.id  = v.assigned_by
  LEFT JOIN users est ON est.id = v.editor_approval_sent_to
  LEFT JOIN users cu  ON cu.id  = v.created_by`;

// Which campaigns a read covers:
//   undefined           every campaign
//   a campaign id       just that one
//   { sql, args }       the campaigns matching a date filter (dateFilter.js), e.g. Home's year
// → { sql: "AND …" or "", args } on a table whose campaign_id column is `column`.
export function campaignScope(scope, column) {
  if (scope === undefined) return { sql: "", args: [] };
  if (typeof scope === "object" && scope !== null) {
    if (!scope.sql) return { sql: "", args: [] }; // no date filter = every campaign
    return { sql: ` AND ${column} IN (SELECT c.id FROM influencer_campaigns c WHERE 1 = 1${scope.sql})`, args: scope.args };
  }
  return { sql: ` AND ${column} = ?`, args: [scope] };
}

// Activity history of the ad videos in `where` (an { sql, args } on h.…): { ad video id: [steps, oldest first] }.
async function loadHistories(db, where) {
  const rows = await db.all(`
      SELECT h.ad_video_id, h.status, h.remarks, h.created_at, h.editor_output_url, h.meta_ads_code, h.meta_ads_name, h.per_live_date,
             u.name AS user_name, st.name AS sent_to_name
      FROM ad_video_history h
      LEFT JOIN users u  ON u.id  = h.created_by
      LEFT JOIN users st ON st.id = h.sent_to
      WHERE 1 = 1${where.sql}
      ORDER BY h.created_at, h.id`, ...where.args);
  const byVideo = {};
  for (const row of rows) {
    (byVideo[row.ad_video_id] ??= []).push({
      user: row.user_name ?? "", comment: row.remarks, status: row.status, created_at: row.created_at,
      sent_to: row.sent_to_name ?? "", editor_output_url: row.editor_output_url ?? "", meta_ads_code: row.meta_ads_code ?? "",
      meta_ads_name: row.meta_ads_name ?? "", per_live_date: row.per_live_date ?? "",
    });
  }
  return byVideo;
}

const toApi = (row, history = []) => ({
  id: row.id,
  campaign_id: row.campaign_id,
  influencer_name: row.influencer_name,
  campaign_approval_status: row.campaign_approval_status, // workflows.js: nothing moves while the campaign is Dropped
  video_no: row.video_no,
  video_type: row.video_type,
  note: row.note,
  editor_assigned_to: row.editor_name ?? "",
  editor_assigned_to_id: row.editor_id,
  editor_assigned_date: row.assigned_date ?? "",
  assigned_by: row.assigned_by_name ?? "",
  video_status: row.video_status,
  video_status_history: history,
  editor_approval_sent_to: row.sent_to_name ?? "",
  editor_approval_sent_to_id: row.editor_approval_sent_to,
  editor_output_url: row.editor_output_url,
  meta_ads_name: row.meta_ads_name,
  meta_ads_code: row.meta_ads_code ?? "",
  per_live_date: row.per_live_date ?? "",
  created_at: row.created_at,
  created_by: row.created_by_name ?? "",
});

// { campaign id: [its ad videos, Ad Video 1 first] } for the campaigns in `scope` (see campaignScope).
// The videos and their histories are read together, not one after the other.
export async function adVideosByCampaign(db, scope) {
  const videos = campaignScope(scope, "v.campaign_id");
  const [rows, histories] = await Promise.all([
    db.all(`${SELECT_VIDEOS} WHERE 1 = 1${videos.sql} ORDER BY v.campaign_id, v.video_no`, ...videos.args),
    loadHistories(db, campaignScope(scope, "h.campaign_id")),
  ]);
  const byCampaign = {};
  for (const row of rows) (byCampaign[row.campaign_id] ??= []).push(toApi(row, histories[row.id]));
  return byCampaign;
}

async function getAdVideo(db, id) {
  const [row, histories] = await Promise.all([
    db.get(`${SELECT_VIDEOS} WHERE v.id = ?`, id),
    loadHistories(db, { sql: " AND h.ad_video_id = ?", args: [id] }),
  ]);
  if (!row) throw notFound("Ad video not found.");
  return toApi(row, histories[id]);
}

// What the campaign table (Home) and its CSV show about a campaign's ad videos. The names differ from the
// ad video's own fields on purpose: "2 of 3 ready" is a summary, never a status to check.
export function adVideoSummary(videos) {
  const { total, ready, live } = adVideoCounts(videos);
  const list = (key) => [...new Set(videos.map((v) => v[key]).filter(Boolean))];
  const progress = (count, word) => (!videos.length ? "" : total ? `${count} of ${total} ${word}` : VIDEO_STATUS.DROPPED);
  return {
    ad_video_editors: list("editor_assigned_to").join(", "),
    ad_video_assigned_date: list("editor_assigned_date").sort().at(-1) ?? "", // latest
    ad_video_notes: list("note").join(", "),
    ad_videos_ready: progress(ready, "ready"),
    ad_video_links: list("editor_output_url").join(", "),
    ad_videos_live: progress(live, "live"),
    first_ad_live_date: list("per_live_date").sort()[0] ?? "", // first ad that went live
    ad_video_meta_ads_names: list("meta_ads_name").join(", "),
    ad_video_meta_ads_codes: list("meta_ads_code").join(", "),
  };
}

/* ── Add / edit (influencer lead, admin) ─────────────────────────────────── */

function assertCanManage(me) {
  if (!canManageAdVideos(me.roles)) throw forbidden("Only an influencer lead can add ad videos and assign editors.");
}

async function approvedCampaign(db, campaignId) {
  const campaign = await db.get("SELECT id, influencer_name, approval_stage, approval_status FROM influencer_campaigns WHERE id = ?", campaignId);
  if (!campaign) throw notFound("Campaign not found.");
  if (!isApproved(campaign)) throw badRequest("Ad videos can be added once the campaign's draft is approved.");
  return campaign;
}

function readNote(value) {
  const note = String(value ?? "").trim();
  if (note.length > MAX_NOTE) throw badRequest(`Note can be at most ${MAX_NOTE} characters.`);
  return note;
}

// Blank = unassigned. Otherwise an active user with the editor role.
async function readEditorId(db, value) {
  if (value === null || value === undefined || value === "") return null;
  return readRequiredEditorId(db, value);
}

async function readRequiredEditorId(db, value) {
  const id = Number(value);
  const row = Number.isInteger(id) ? await db.get(`SELECT u.id FROM users u JOIN user_roles r ON r.user_id = u.id
    WHERE u.id = ? AND u.is_active = 1 AND r.role = 'editor'`, id) : null;
  if (!row) throw badRequest("Choose an active editor.");
  return row.id;
}

// GET /campaigns/:id/ad-videos
export async function listAdVideos(db, campaignId) {
  return (await adVideosByCampaign(db, campaignId))[campaignId] ?? [];
}

function readAdVideoType(value) {
  const videoType = String(value ?? AD_VIDEO_TYPE.PERF_CUT).trim();
  if (!Object.values(AD_VIDEO_TYPE).includes(videoType)) throw badRequest('Type must be "perf_cut" or "direct".');
  return videoType;
}

async function readNewMetaAdsCode(db, value, adVideoId) {
  const metaAdsCode = String(value ?? "").trim();
  if (!metaAdsCode) throw badRequest("Meta Ads Code is required for a Direct ad video.");
  if (metaAdsCode.length > ADS_FIELD_MAX) throw badRequest(`Meta Ads Code can be at most ${ADS_FIELD_MAX} characters.`);
  await assertAdsValueFree(db, "meta_ads_code", "Meta Ads Code", metaAdsCode, adVideoId);
  return metaAdsCode;
}

// POST /campaigns/:id/ad-videos   { video_type, note, editor_id?, meta_ads_code? }
//   • number = the campaign's highest + 1 ("Ad Video 2"); Meta Ads Name starts blank (the perf team enters it)
//   • perf_cut: editor_id required → "Pending"
//   • direct:   meta_ads_code required (unique) → "Sent for performance", and the Request to Live email goes out
export async function createAdVideo(db, campaignId, input, me, { config, background } = {}) {
  assertCanManage(me);
  await approvedCampaign(db, campaignId); // 400 unless the campaign is approved
  const videoType = readAdVideoType(input.video_type);
  const isDirect = videoType === AD_VIDEO_TYPE.DIRECT;
  const editorId = isDirect ? null : await readRequiredEditorId(db, input.editor_id);
  const metaAdsCode = isDirect ? await readNewMetaAdsCode(db, input.meta_ads_code, 0) : "";
  const startStatus = isDirect ? VIDEO_STATUS.SENT_FOR_PERFORMANCE : WORKFLOWS[WORKFLOW].default;
  const now = nowIso();
  const record = {
    campaign_id: campaignId, video_type: videoType, note: readNote(input.note), meta_ads_code: metaAdsCode,
    editor_id: editorId, assigned_by: editorId ? me.id : null, assigned_date: editorId ? now.slice(0, 10) : null,
    video_status: startStatus,
    created_at: now, created_by: me.id, modified_at: now, modified_by: me.id,
  };
  const [inserted] = await db.batch([
    [`INSERT INTO ad_videos (${columnList(record)}, video_no)
      SELECT ${placeholders(record)}, n.next_no
      FROM (SELECT COALESCE(MAX(video_no), 0) + 1 AS next_no FROM ad_videos WHERE campaign_id = ?) n`,
      ...Object.values(record), campaignId],
    // Nothing else can write in the middle of a batch, so the highest id is the one just inserted.
    [`INSERT INTO ad_video_history (campaign_id, ad_video_id, editor_id, status, remarks, meta_ads_code, created_at, created_by, modified_at, modified_by)
      VALUES (?, (SELECT MAX(id) FROM ad_videos), ?, ?, ?, ?, ?, ?, ?, ?)`,
      campaignId, editorId, startStatus, isDirect ? "Ad video added (Direct)" : "Ad video added", metaAdsCode, now, me.id, now, me.id],
  ]);
  const saved = await getAdVideo(db, inserted.lastRowId);
  if (isDirect && config && background) background(sendRequestToLiveMail(db, config, saved, me));
  return saved;
}

// PATCH /ad-videos/:id   { note?, editor_id? }
// Not once editing is done (Sent for performance, Live) or the video is Dropped. Only the FIRST editor is assigned
// here; changing one is the workflow step "Editor Changed" (addAdVideoActivity), so it always has a comment.
export async function updateAdVideo(db, id, input, me) {
  assertCanManage(me);
  const video = await getAdVideo(db, id);
  // An existing ad video can be changed while its campaign is not Dropped (a campaign moved back to an
  // earlier stage by migrations/0027 keeps its videos); new ones need the draft approved (createAdVideo).
  if (!isCampaignActiveStatus(video.campaign_approval_status)) throw badRequest("Its campaign is Dropped: revive the campaign first.");
  const from = video.video_status;
  if (isAdVideoLocked(video)) throw badRequest(`This ad video is "${from}": it can no longer be changed. Add a new ad video instead.`);

  const now = nowIso();
  const cols = { modified_at: now, modified_by: me.id };
  if (has(input, "note")) cols.note = readNote(input.note);
  let editorChanged = false;
  if (has(input, "editor_id") && String(input.editor_id ?? "") !== String(video.editor_assigned_to_id ?? "")) {
    if (isDirectAdVideo(video)) throw badRequest("A Direct ad video has no editor.");
    if (video.editor_assigned_to_id) throw badRequest('This ad video already has an editor. Use "Editor Changed" in its Ad Video Status.');
    const editorId = await readEditorId(db, input.editor_id);
    editorChanged = true;
    Object.assign(cols, { editor_id: editorId, assigned_by: editorId ? me.id : null, assigned_date: editorId ? now.slice(0, 10) : null });
  }
  const statements = [];
  if (editorChanged) {
    const name = (await db.get("SELECT name FROM users WHERE id = ?", cols.editor_id)).name;
    statements.push([`INSERT INTO ad_video_history (campaign_id, ad_video_id, editor_id, status, remarks, created_at, created_by, modified_at, modified_by)
      SELECT ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM ad_videos WHERE id = ? AND video_status = ? AND editor_id IS NULL)`,
      video.campaign_id, id, cols.editor_id, from, `Editor: Unassigned → ${name}`, now, me.id, now, me.id, id, from]);
  }
  statements.push([`UPDATE ad_videos SET ${assignments(cols)} WHERE id = ? AND video_status = ? AND editor_id IS ?`,
    ...Object.values(cols), id, from, video.editor_assigned_to_id]);
  const results = await db.batch(statements);
  if (results.at(-1).changes === 0) throw conflict("Someone else has just changed this ad video. Reload the page and try again.");
  return getAdVideo(db, id);
}

/* ── Ad Video Status steps ───────────────────────────────────────────────── */

// A name / code another ad video already uses (case ignored) → 400. `key` is "meta_ads_name" or "meta_ads_code".
async function assertAdsValueFree(db, key, label, value, id) {
  const taken = await db.get(`SELECT v.video_no, c.influencer_name FROM ad_videos v JOIN influencer_campaigns c ON c.id = v.campaign_id
    WHERE v.${key} = ? COLLATE NOCASE AND v.id <> ?`, value, id);
  if (taken) throw badRequest(`${label} "${value}" is already used by ${taken.influencer_name} · Ad Video ${taken.video_no}.`);
}

// POST /ad-videos/:id/activities   { workflow: "video", status, comment, sent_to?, editor_output_url?, meta_ads_code?, per_live_date?, new_editor_id? }
//   1. the user's roles must allow the step (workflows.js, nextVideoStages); while the video is with the
//      editor, the steps belong to the assigned editor                                         → else 403
//      "Editor Changed" (influencer lead, admin): new_editor_id = another active editor. The video goes to
//      that person, its output link and "Send to" are cleared (the old ones stay in the history)
//   2. comment and the status's `fields` are required                                          → else 400
//      Perf cut "Sent for approval": Send to and the Editor output URL. "Live": Perf Live Date and a saved Meta Ads Name.
//      Direct "Sent for performance" (again, after Rejected): the Meta Ads Code (at most 200 characters, not used
//      by another ad video). "Live": Perf Live Date. Only the fields of the chosen status are saved.
//   3. in ONE batch: the history row and the video's new values. It writes only while the status and the
//      editor are still the ones checked above                                                  → else 409
//   4. → "Sent for performance", once saved: the "Request to Live" email goes out in the background (the
//      answer does not wait for it) and is written to email_log. Only the request whose save moved the video
//      there gets here, so it is sent once each time the influencer lead approves the video.
// `background(promise)` keeps work running after the answer (Cloudflare: ctx.waitUntil, see app.js).
export async function addAdVideoActivity(db, id, input, me, { config, background } = {}) {
  if (String(input.workflow ?? WORKFLOW) !== WORKFLOW) throw badRequest(`Workflow must be "${WORKFLOW}" (the Ad Video Status).`);
  const wf = WORKFLOWS[WORKFLOW];
  const video = await getAdVideo(db, id);
  const to = String(input.status ?? "").trim();
  const comment = String(input.comment ?? "").trim();

  if (!nextVideoStages(video, WORKFLOW, me).includes(to)) {
    throw forbidden(`You cannot set "${to}" from "${currentStage(video, WORKFLOW)}" on this ad video.`);
  }
  // The values this status asks for, and nothing else.
  const fields = stageFieldsFor(WORKFLOW, to, video);
  const extras = {};
  if (fields.includes("editor_output_url")) extras.editor_output_url = String(input.editor_output_url ?? "").trim();
  if (fields.includes("meta_ads_code")) extras.meta_ads_code = String(input.meta_ads_code ?? "").trim();
  if (fields.includes("per_live_date")) extras.per_live_date = toDate("per_live_date", input.per_live_date);
  try {
    addActivity(video, WORKFLOW, { to, comment, user: me.name, roles: me.roles, sent_to: input.sent_to, new_editor_id: input.new_editor_id, ...extras }); // shared rule checks
  } catch (error) {
    throw badRequest(error.message);
  }
  if (extras.meta_ads_code !== undefined) {
    if (extras.meta_ads_code.length > ADS_FIELD_MAX) throw badRequest(`Meta Ads Code can be at most ${ADS_FIELD_MAX} characters.`);
    const metaAdsCodeIsNewAndFilled = extras.meta_ads_code && extras.meta_ads_code.toLowerCase() !== video.meta_ads_code.toLowerCase();
    if (metaAdsCodeIsNewAndFilled) await assertAdsValueFree(db, "meta_ads_code", "Meta Ads Code", extras.meta_ads_code, id);
  }
  const sentTo = await sendToUserId(db, WORKFLOW, to, input.sent_to); // null unless this status needs "Send to"

  const changesEditor = to === VIDEO_STATUS.EDITOR_CHANGED;
  const newEditorId = changesEditor ? await readEditorId(db, input.new_editor_id) : null;
  if (changesEditor && newEditorId === video.editor_assigned_to_id) throw badRequest("Choose a different editor.");
  const newEditorName = newEditorId ? (await db.get("SELECT name FROM users WHERE id = ?", newEditorId)).name : "";

  const now = nowIso();
  const from = video.video_status;
  const editorId = video.editor_assigned_to_id;
  const audit = { created_at: now, created_by: me.id, modified_at: now, modified_by: me.id };
  const history = {
    campaign_id: video.campaign_id, ad_video_id: id, status: to,
    remarks: changesEditor ? `${video.editor_assigned_to} → ${newEditorName}: ${comment}` : comment,
    editor_id: newEditorId ?? editorId, meta_ads_name: video.meta_ads_name, ...extras,
    ...(sentTo ? { sent_to: sentTo } : {}), ...audit,
  };
  const cols = { [wf.statusKey]: to, ...extras, ...(sentTo ? { [wf.sentToKey]: sentTo } : {}),
    ...(changesEditor ? { editor_id: newEditorId, assigned_by: me.id, assigned_date: now.slice(0, 10), editor_output_url: "", editor_approval_sent_to: null } : {}),
    modified_at: now, modified_by: me.id };
  const unchanged = `id = ? AND ${wf.statusKey} = ? AND editor_id IS ?`;
  const results = await db.batch([
    [`INSERT INTO ad_video_history (${columnList(history)}) SELECT ${placeholders(history)}
      WHERE EXISTS (SELECT 1 FROM ad_videos WHERE ${unchanged})`, ...Object.values(history), id, from, editorId],
    [`UPDATE ad_videos SET ${assignments(cols)} WHERE ${unchanged}`, ...Object.values(cols), id, from, editorId],
  ]);
  if (results[1].changes === 0) throw conflict("Someone else has just changed this ad video. Reload the page and try again.");
  const saved = await getAdVideo(db, id);
  if (to === VIDEO_STATUS.SENT_FOR_PERFORMANCE && config && background) {
    background(sendRequestToLiveMail(db, config, saved, me));
  }
  return saved;
}

// Sends the "Request to Live" email for a video that has just become "Sent for performance" and logs the
// attempt. Never throws: sendMail answers instead of throwing, and a failed log write is only reported.
async function sendRequestToLiveMail(db, config, video, me) {
  const { categoryName, pocEmail } = await campaignCategoryAndPocEmail(db, video.campaign_id);
  const recipients = requestToLiveRecipientsFor(categoryName);
  const result = await sendMail(config, {
    to: recipients.to,
    cc: [...(recipients.cc ?? []), ...(pocEmail ? [pocEmail] : [])],
    // template left out → mail.js DEFAULT_TEMPLATE ("sentForPerformance")
    data: {
      campaignId: video.campaign_id, adVideoNo: video.video_no, influencerName: video.influencer_name,
      editorOutputUrl: video.editor_output_url, metaAdsCode: video.meta_ads_code, metaAdsName: video.meta_ads_name, adVideoId: video.id,
      isDirectAdVideo: isDirectAdVideo(video),
    },
  });
  try {
    await db.run(
      `INSERT INTO email_log (ad_video_id, campaign_id, to_emails, cc_emails, subject, body, body_html, status, error, sent_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      video.id, video.campaign_id, result.to.join(", "), result.cc.join(", "), result.subject, result.body, result.html,
      result.status, result.error ?? "", me.id, nowIso(),
    );
  } catch (error) {
    console.error(`email_log: could not record the email for ad video ${video.id} (${result.status}):`, error);
  }
}

/* ── Ads details: Meta Ads Name, Perf Live Date, and the video's source ──── */

const ADS_DETAILS_FIELD_LABELS = {
  editor_output_url: "Editor Output URL", meta_ads_code: "Meta Ads Code", meta_ads_name: "Meta Ads Name", per_live_date: "Perf Live Date",
};
const WHO_CAN_EDIT_EACH_ADS_DETAILS_FIELD = {
  editor_output_url: "The assigned editor, the influencer and the influencer lead can change the Editor Output URL until the video is Live.",
  meta_ads_code: "The influencer and the influencer lead can change the Meta Ads Code until the video is Live.",
  meta_ads_name: 'Only the perf team can change the Meta Ads Name, once the video is "Sent for performance".',
  per_live_date: 'Only the perf team can change the Perf Live Date, once the video is "Sent for performance".',
};

// PATCH /ad-videos/:id/ads   { editor_output_url?, meta_ads_code?, meta_ads_name?, per_live_date? }   (left out = unchanged)
//   0. each changed field must be one this user can edit (workflows.js adVideoFieldsUserCanEdit)        → else 403
//      perf cut Editor Output URL: assigned editor, influencer, influencer lead, admin; before Live / Dropped
//      Direct Meta Ads Code:       influencer, influencer lead, admin; before Live / Dropped
//      Meta Ads Name, Perf Live Date: perf team, admin; at Sent for performance or Live
//   1. checkVideoSource and checkAdsDetails (lengths, dates, what Live needs)                          → else 400
//   2. a Meta Ads Code or Name that another ad video already uses (case ignored)                       → 400
//   3. in ONE batch: the new values and a history row that keeps the CURRENT status, with what changed as
//      its remark. No email. Nothing changed → no write. Writes only while nothing changed meanwhile     → else 409
export async function updateAdVideoAds(db, id, input, me) {
  const video = await getAdVideo(db, id);
  const fieldsThisUserCanEdit = adVideoFieldsUserCanEdit(video, me);
  const sentValueOrCurrent = (field) => (has(input, field) ? String(input[field] ?? "").trim() : String(video[field] ?? ""));
  const changedFields = Object.keys(ADS_DETAILS_FIELD_LABELS).filter((field) => sentValueOrCurrent(field) !== String(video[field] ?? ""));
  const fieldThisUserCannotEdit = changedFields.find((field) => !fieldsThisUserCanEdit.includes(field));
  if (fieldThisUserCannotEdit) throw forbidden(WHO_CAN_EDIT_EACH_ADS_DETAILS_FIELD[fieldThisUserCannotEdit]);
  if (!changedFields.length) return video;

  let next;
  try {
    const sourceField = videoSourceFieldFor(video);
    const checkedSource = changedFields.includes(sourceField) ? checkVideoSource(sentValueOrCurrent(sourceField), video) : video[sourceField];
    next = {
      ...checkAdsDetails({
        meta_ads_name: sentValueOrCurrent("meta_ads_name"),
        meta_ads_code: video.meta_ads_code,
        per_live_date: sentValueOrCurrent("per_live_date"),
      }, video),
      editor_output_url: video.editor_output_url,
      meta_ads_code: video.meta_ads_code,
      [sourceField]: checkedSource,
    };
  } catch (error) {
    throw badRequest(error.message);
  }
  next.per_live_date = toDate("per_live_date", next.per_live_date) ?? ""; // a real calendar date
  for (const field of ["meta_ads_name", "meta_ads_code"]) {
    if (next[field] && next[field].toLowerCase() !== video[field].toLowerCase()) {
      await assertAdsValueFree(db, field, ADS_DETAILS_FIELD_LABELS[field], next[field], id);
    }
  }
  const changes = changedFields.map((field) => `${ADS_DETAILS_FIELD_LABELS[field]}: ${video[field] || "—"} → ${next[field] || "—"}`);

  const now = nowIso();
  const status = video.video_status;
  const history = {
    campaign_id: video.campaign_id, ad_video_id: id, status, editor_id: video.editor_assigned_to_id,
    editor_output_url: next.editor_output_url, meta_ads_code: next.meta_ads_code,
    meta_ads_name: next.meta_ads_name, per_live_date: next.per_live_date || null,
    remarks: `Ads details updated · ${changes.join(" · ")}`,
    created_at: now, created_by: me.id, modified_at: now, modified_by: me.id,
  };
  const unchanged = `id = ? AND editor_output_url = ? AND meta_ads_code = ? AND meta_ads_name = ?
    AND COALESCE(per_live_date, '') = ? AND video_status = ?`;
  const args = [id, video.editor_output_url, video.meta_ads_code, video.meta_ads_name, video.per_live_date ?? "", status];
  const results = await db.batch([
    [`INSERT INTO ad_video_history (${columnList(history)}) SELECT ${placeholders(history)}
      WHERE EXISTS (SELECT 1 FROM ad_videos WHERE ${unchanged})`, ...Object.values(history), ...args],
    [`UPDATE ad_videos SET editor_output_url = ?, meta_ads_code = ?, meta_ads_name = ?, per_live_date = ?, modified_at = ?, modified_by = ?
      WHERE ${unchanged}`,
      next.editor_output_url, next.meta_ads_code, next.meta_ads_name, next.per_live_date || null, now, me.id, ...args],
  ]);
  if (results[1].changes === 0) throw conflict("Someone else has just changed this ad video. Reload the page and try again.");
  return getAdVideo(db, id);
}
