// Ad Videos: the videos our editors make for a campaign and the perf team runs as Meta ads.
// A campaign has as many as needed (or none). Each has its own editor, editor status and perf status.
// An ad video carries the same editor_… / perf_… fields the shared rules in workflows.js read.
import {
  EDITOR_STATUS, WORKFLOWS, isApproved, currentStage, addActivity, isWorkflowOpen, workflowsOpenedBy, canManageAdVideos,
  nextVideoStages, adVideoCounts, canEditAdsDetails, checkAdsDetails,
} from "../../../shared/workflows.js";
import { badRequest, conflict, forbidden, notFound } from "../http.js";
import { nowIso } from "../db/database.js";
import { assignments, columnList, has, placeholders, sendToUserId, toDate } from "./shared.js";

// Workflow key → history table, and the extra columns each step carries.
const HISTORY = {
  editor: { table: "editor_status_history", extras: ["editor_output_url"], sentTo: true },
  perf: { table: "perf_team_history", extras: ["per_live_date", "ads_name"], sentTo: false },
};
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

// Editor and perf history of the ad videos in `where` (an { sql, args } on h.…), read together.
async function loadHistories(db, where) {
  const byVideo = {};
  const tables = Object.entries(HISTORY);
  const results = await Promise.all(tables.map(([, { table, extras, sentTo }]) => db.all(`
      SELECT h.ad_video_id, h.status, h.remarks, h.created_at, u.name AS user_name
             ${extras.map((col) => `, h.${col}`).join("")}
             ${sentTo ? ", st.name AS sent_to_name" : ""}
      FROM ${table} h LEFT JOIN users u ON u.id = h.created_by
      ${sentTo ? "LEFT JOIN users st ON st.id = h.sent_to" : ""}
      WHERE h.ad_video_id IS NOT NULL${where.sql}
      ORDER BY h.created_at, h.id`, ...where.args)));
  tables.forEach(([key, { extras, sentTo }], i) => {
    for (const row of results[i]) {
      const entry = { user: row.user_name ?? "", comment: row.remarks, status: row.status, created_at: row.created_at };
      extras.forEach((col) => { entry[col] = row[col] ?? ""; });
      if (sentTo) entry.sent_to = row.sent_to_name ?? "";
      ((byVideo[row.ad_video_id] ??= {})[WORKFLOWS[key].historyKey] ??= []).push(entry);
    }
  });
  return byVideo;
}

const toApi = (row, histories = {}) => ({
  id: row.id,
  campaign_id: row.campaign_id,
  influencer_name: row.influencer_name,
  campaign_approval_status: row.campaign_approval_status, // workflows.js: the editor can be changed only when approved
  video_no: row.video_no,
  note: row.note,
  editor_assigned_to: row.editor_name ?? "",
  editor_assigned_to_id: row.editor_id,
  editor_assigned_date: row.assigned_date ?? "",
  assigned_by: row.assigned_by_name ?? "",
  editor_status: row.editor_status,
  editor_status_history: histories.editor_status_history ?? [],
  editor_approval_sent_to: row.sent_to_name ?? "",
  editor_approval_sent_to_id: row.editor_approval_sent_to,
  editor_output_url: row.editor_output_url,
  perf_team_status: row.perf_team_status,
  perf_team_history: histories.perf_team_history ?? [],
  ads_name: row.ads_name,
  ads_code: row.ads_code ?? "",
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
  const progress = (count, word) => (!videos.length ? "" : total ? `${count} of ${total} ${word}` : EDITOR_STATUS.DROPPED);
  return {
    ad_video_editors: list("editor_assigned_to").join(", "),
    ad_video_assigned_date: list("editor_assigned_date").sort().at(-1) ?? "", // latest
    ad_video_notes: list("note").join(", "),
    ad_videos_ready: progress(ready, "ready"),
    ad_video_links: list("editor_output_url").join(", "),
    ad_videos_live: progress(live, "live"),
    first_ad_live_date: list("per_live_date").sort()[0] ?? "", // first ad that went live
    ad_video_ads_names: list("ads_name").join(", "),
    ad_video_ads_codes: list("ads_code").join(", "),
  };
}

/* ── Add / edit (influencer lead, admin) ─────────────────────────────────── */

function assertCanManage(me) {
  if (!canManageAdVideos(me.roles)) throw forbidden("Only an influencer lead can add ad videos and assign editors.");
}

async function approvedCampaign(db, campaignId) {
  const campaign = await db.get("SELECT id, influencer_name, approval_status FROM influencer_campaigns WHERE id = ?", campaignId);
  if (!campaign) throw notFound("Campaign not found.");
  if (!isApproved(campaign)) throw badRequest("Ad videos are available after the campaign is approved.");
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

// POST /campaigns/:id/ad-videos   { note, editor_id }
//   • number = the campaign's highest + 1; ads_name is generated from it (Neha_101_AV1)
//   • starts at editor "Pending" with its first history row; perf starts when editing is Closed
export async function createAdVideo(db, campaignId, input, me) {
  assertCanManage(me);
  const campaign = await approvedCampaign(db, campaignId);
  const editorId = await readEditorId(db, input.editor_id);
  const now = nowIso();
  const namePart = campaign.influencer_name.replace(/[^\p{L}\p{N}]+/gu, "") || "Campaign";
  const record = {
    campaign_id: campaignId, note: readNote(input.note),
    editor_id: editorId, assigned_by: editorId ? me.id : null, assigned_date: editorId ? now.slice(0, 10) : null,
    editor_status: WORKFLOWS.editor.default,
    created_at: now, created_by: me.id, modified_at: now, modified_by: me.id,
  };
  const [inserted] = await db.batch([
    [`INSERT INTO ad_videos (${columnList(record)}, video_no, ads_name)
      SELECT ${placeholders(record)}, n.next_no, ? || n.next_no
      FROM (SELECT COALESCE(MAX(video_no), 0) + 1 AS next_no FROM ad_videos WHERE campaign_id = ?) n`,
      ...Object.values(record), `${namePart}_${campaignId}_AV`, campaignId],
    // Nothing else can write in the middle of a batch, so the highest id is the one just inserted.
    [`INSERT INTO editor_status_history (campaign_id, ad_video_id, editor_id, status, remarks, created_at, created_by, modified_at, modified_by)
      VALUES (?, (SELECT MAX(id) FROM ad_videos), ?, ?, ?, ?, ?, ?, ?)`,
      campaignId, editorId, WORKFLOWS.editor.default, "Ad video added", now, me.id, now, me.id],
  ]);
  return getAdVideo(db, inserted.lastRowId);
}

// PATCH /ad-videos/:id   { note?, editor_id? }
// Not after editing is Closed or Dropped. Only the FIRST editor is assigned
// here; changing one is the workflow step "Editor Changed" (addAdVideoActivity), so it always has a comment.
export async function updateAdVideo(db, id, input, me) {
  assertCanManage(me);
  const video = await getAdVideo(db, id);
  await approvedCampaign(db, video.campaign_id);
  const from = video.editor_status;
  if (from === EDITOR_STATUS.CLOSED || from === EDITOR_STATUS.DROPPED) throw badRequest(`Editing is ${from}. Add a new ad video instead.`);

  const now = nowIso();
  const cols = { modified_at: now, modified_by: me.id };
  if (has(input, "note")) cols.note = readNote(input.note);
  let editorChanged = false;
  if (has(input, "editor_id") && String(input.editor_id ?? "") !== String(video.editor_assigned_to_id ?? "")) {
    if (video.editor_assigned_to_id) throw badRequest('This ad video already has an editor. Use "Editor Changed" in its editor status.');
    const editorId = await readEditorId(db, input.editor_id);
    editorChanged = true;
    Object.assign(cols, { editor_id: editorId, assigned_by: editorId ? me.id : null, assigned_date: editorId ? now.slice(0, 10) : null });
  }
  const statements = [];
  if (editorChanged) {
    const name = (await db.get("SELECT name FROM users WHERE id = ?", cols.editor_id)).name;
    statements.push([`INSERT INTO editor_status_history (campaign_id, ad_video_id, editor_id, status, remarks, created_at, created_by, modified_at, modified_by)
      SELECT ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM ad_videos WHERE id = ? AND editor_status = ? AND editor_id IS NULL)`,
      video.campaign_id, id, cols.editor_id, from, `Editor: Unassigned → ${name}`, now, me.id, now, me.id, id, from]);
  }
  statements.push([`UPDATE ad_videos SET ${assignments(cols)} WHERE id = ? AND editor_status = ? AND editor_id IS ?`,
    ...Object.values(cols), id, from, video.editor_assigned_to_id]);
  const results = await db.batch(statements);
  if (results.at(-1).changes === 0) throw conflict("Someone else has just changed this ad video. Reload the page and try again.");
  return getAdVideo(db, id);
}

/* ── Editor / perf activity ──────────────────────────────────────────────── */

// POST /ad-videos/:id/activities   { workflow: "editor" | "perf", status, comment, sent_to?, editor_output_url?, per_live_date?, new_editor_id? }
//   0. perf only after this video's editor status is Closed                              → else 403
//   1. the user's roles must allow the step; an editor's steps belong to the assigned editor → else 403
//      "Editor Changed" (influencer lead, admin): new_editor_id = another active editor. The video goes to
//      that person, its output link and "Send to" are cleared (the old ones stay in the history)
//   2. comment and the stage's `fields` (workflows.js) are required                       → else 400
//   3. in ONE batch: the history row, the video's status, and (editor → Closed) perf starts at "Pending".
//      It writes only while the status and the editor are still the ones checked above     → else 409
export async function addAdVideoActivity(db, id, input, me) {
  const key = String(input.workflow ?? "");
  if (!has(HISTORY, key)) throw badRequest(`Workflow must be one of: ${Object.keys(HISTORY).join(", ")}.`);
  const wf = WORKFLOWS[key];
  const video = await getAdVideo(db, id);
  const to = String(input.status ?? "").trim();
  const comment = String(input.comment ?? "").trim();

  if (!isWorkflowOpen(video, key)) throw forbidden(wf.opensWhen.message);
  if (!nextVideoStages(video, key, me).includes(to)) {
    throw forbidden(`You cannot set "${to}" from "${currentStage(video, key)}" on this ad video.`);
  }
  const extras = {};
  const changesEditor = key === "editor" && to === EDITOR_STATUS.EDITOR_CHANGED;
  if (key === "editor" && !changesEditor && has(input, "editor_output_url")) extras.editor_output_url = String(input.editor_output_url ?? "").trim();
  if (key === "perf" && has(input, "per_live_date")) extras.per_live_date = toDate("per_live_date", input.per_live_date);
  try {
    addActivity(video, key, { to, comment, user: me.name, roles: me.roles, sent_to: input.sent_to, new_editor_id: input.new_editor_id, ...extras }); // shared rule checks
  } catch (error) {
    throw badRequest(error.message);
  }
  const sentTo = await sendToUserId(db, key, to, input.sent_to); // null unless this stage needs "Send to"

  const newEditorId = changesEditor ? await readEditorId(db, input.new_editor_id) : null;
  if (changesEditor && newEditorId === video.editor_assigned_to_id) throw badRequest("Choose a different editor.");
  const newEditorName = newEditorId ? (await db.get("SELECT name FROM users WHERE id = ?", newEditorId)).name : "";

  const now = nowIso();
  const from = video[wf.statusKey] ?? null;
  const editorId = video.editor_assigned_to_id;
  const audit = { created_at: now, created_by: me.id, modified_at: now, modified_by: me.id };
  const history = {
    campaign_id: video.campaign_id, ad_video_id: id, status: to,
    remarks: changesEditor ? `${video.editor_assigned_to} → ${newEditorName}: ${comment}` : comment, ...extras,
    ...(key === "editor" ? { editor_id: newEditorId ?? editorId } : { ads_name: video.ads_name }),
    ...(sentTo ? { sent_to: sentTo } : {}), ...audit,
  };
  const cols = { [wf.statusKey]: to, ...extras, ...(sentTo ? { [wf.sentToKey]: sentTo } : {}),
    ...(changesEditor ? { editor_id: newEditorId, assigned_by: me.id, assigned_date: now.slice(0, 10), editor_output_url: "", editor_approval_sent_to: null } : {}),
    modified_at: now, modified_by: me.id };
  const unchanged = `id = ? AND ${wf.statusKey} IS ? AND editor_id IS ?`;
  const results = await db.batch([
    [`INSERT INTO ${HISTORY[key].table} (${columnList(history)}) SELECT ${placeholders(history)}
      WHERE EXISTS (SELECT 1 FROM ad_videos WHERE ${unchanged})`, ...Object.values(history), id, from, editorId],
    [`UPDATE ad_videos SET ${assignments(cols)} WHERE ${unchanged}`, ...Object.values(cols), id, from, editorId],
    ...workflowsOpenedBy(key, to).flatMap((opened) => startWorkflowStatements(video, opened, me, now)),
  ]);
  if (results[1].changes === 0) throw conflict("Someone else has just changed this ad video. Reload the page and try again.");
  return getAdVideo(db, id);
}

/* ── Ads Name / Ads Code (perf team, admin) ──────────────────────────────── */

// PATCH /ad-videos/:id/ads   { ads_name, ads_code, per_live_date }   (a field left out stays as it is)
//   0. perf team or admin, once perf has started (any perf stage, Live and Dropped included) → else 403
//   1. name or code filled in, each at most 200 characters; per_live_date a date, required
//      while the perf status is Live                                                          → else 400
//   2. a name / code that another ad video already uses (case ignored)                        → 400
//   3. in ONE batch: the new values and a perf history row that keeps the CURRENT perf status
//      (the status never changes here), with what changed as its remark. Nothing changed → no write.
//      It writes only while the name, code, date and status are still the ones read           → else 409
export async function updateAdVideoAds(db, id, input, me) {
  const video = await getAdVideo(db, id);
  if (!canEditAdsDetails(video, me.roles)) {
    throw forbidden(isWorkflowOpen(video, "perf") ? "Only the perf team can change the ads details." : WORKFLOWS.perf.opensWhen.message);
  }
  let next;
  try {
    next = checkAdsDetails({
      ads_name: has(input, "ads_name") ? input.ads_name : video.ads_name,
      ads_code: has(input, "ads_code") ? input.ads_code : video.ads_code,
      per_live_date: has(input, "per_live_date") ? input.per_live_date : video.per_live_date,
    }, video.perf_team_status);
  } catch (error) {
    throw badRequest(error.message);
  }
  next.per_live_date = toDate("per_live_date", next.per_live_date) ?? ""; // a real calendar date
  const changes = [["Ads Name", "ads_name"], ["Ads Code", "ads_code"], ["Perf Live Date", "per_live_date"]]
    .filter(([, key]) => next[key] !== video[key])
    .map(([label, key]) => `${label}: ${video[key] || "—"} → ${next[key] || "—"}`);
  if (!changes.length) return video;

  for (const [label, key] of [["Ads Name", "ads_name"], ["Ads Code", "ads_code"]]) {
    if (!next[key] || next[key].toLowerCase() === video[key].toLowerCase()) continue;
    const taken = await db.get(`SELECT v.video_no, c.influencer_name FROM ad_videos v JOIN influencer_campaigns c ON c.id = v.campaign_id
      WHERE v.${key} = ? COLLATE NOCASE AND v.id <> ?`, next[key], id);
    if (taken) throw badRequest(`${label} "${next[key]}" is already used by ${taken.influencer_name} · Ad Video ${taken.video_no}.`);
  }

  const now = nowIso();
  const status = video.perf_team_status;
  const history = {
    campaign_id: video.campaign_id, ad_video_id: id, status: currentStage(video, "perf") ?? WORKFLOWS.perf.firstStatus,
    ads_name: next.ads_name, per_live_date: next.per_live_date || null, // the Ads Code change is in the remarks
    remarks: `Ads details updated · ${changes.join(" · ")}`,
    created_at: now, created_by: me.id, modified_at: now, modified_by: me.id,
  };
  const unchanged = "id = ? AND ads_name = ? AND ads_code = ? AND COALESCE(per_live_date, '') = ? AND perf_team_status IS ?";
  const args = [id, video.ads_name, video.ads_code, video.per_live_date, status];
  const results = await db.batch([
    [`INSERT INTO perf_team_history (${columnList(history)}) SELECT ${placeholders(history)}
      WHERE EXISTS (SELECT 1 FROM ad_videos WHERE ${unchanged})`, ...Object.values(history), ...args],
    [`UPDATE ad_videos SET ads_name = ?, ads_code = ?, per_live_date = ?, modified_at = ?, modified_by = ? WHERE ${unchanged}`,
      next.ads_name, next.ads_code, next.per_live_date || null, now, me.id, ...args],
  ]);
  if (results[1].changes === 0) throw conflict("Someone else has just changed this ad video. Reload the page and try again.");
  return getAdVideo(db, id);
}

// First status + first history row of a workflow that has just opened (perf → "Pending").
// Both write only while it has no status yet and editing is really Closed, so it can never start twice.
function startWorkflowStatements(video, key, me, now) {
  const wf = WORKFLOWS[key];
  const gate = wf.opensWhen;
  const ready = `id = ? AND COALESCE(${wf.statusKey}, '') = '' AND ${WORKFLOWS[gate.workflow].statusKey} = ?`;
  return [
    [`INSERT INTO ${HISTORY[key].table} (campaign_id, ad_video_id, status, remarks, created_at, created_by, modified_at, modified_by)
      SELECT ?, ?, ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM ad_videos WHERE ${ready})`,
      video.campaign_id, video.id, wf.firstStatus, gate.startComment, now, me.id, now, me.id, video.id, gate.status],
    [`UPDATE ad_videos SET ${wf.statusKey} = ? WHERE ${ready}`, wf.firstStatus, video.id, gate.status],
  ];
}
