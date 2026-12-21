export const ADMIN_ROLE = "admin";

// Every status, by name: use these instead of writing the text again.
// Approval runs in STAGES (approval_stage); at every stage the campaign has one of these statuses
// (approval_status). Going live is not an approval status: each post has its own post_status.
export const APPROVAL_STATUS = Object.freeze({
  PENDING: "Pending", SENT_FOR_APPROVAL: "Sent for approval", CHANGES_REQUESTED: "Changes Requested",
  APPROVED: "Approved", DROPPED: "Dropped",
});
// Approval stages, in order (influencer_campaigns.approval_stage).
export const APPROVAL_STAGE = Object.freeze({
  PENDING: "Pending", SOFT_APPROVAL: "Soft Approval", NEGOTIATION: "Negotiation",
  SCRIPTING: "Service Aligned & Scripting", SHOOT_DRAFT: "Shoot Aligned & Draft",
});
export const APPROVAL_STAGES = Object.freeze(Object.values(APPROVAL_STAGE));
// Post status (campaign_posts.post_status): every post goes live on its own, once the draft is approved.
export const POST_STATUS = Object.freeze({ PENDING: "Pending", LIVE: "Live", DROPPED: "Dropped" });
// Ad Video Status: ONE status per ad video, from editing to the ad being live (editor + perf in one flow).
export const VIDEO_STATUS = Object.freeze({
  PENDING: "Pending", WIP: "WIP", SENT_FOR_APPROVAL: "Sent for approval", CHANGES_REQUESTED: "Changes Requested",
  EDITOR_CHANGED: "Editor Changed", SENT_FOR_PERFORMANCE: "Sent for performance", LIVE: "Live", REJECTED: "Rejected",
  DROPPED: "Dropped",
});

// Ad video type, chosen when the ad video is added (ad_videos.video_type).
export const AD_VIDEO_TYPE = Object.freeze({ PERF_CUT: "perf_cut", DIRECT: "direct" });
export const AD_VIDEO_TYPE_LABELS = Object.freeze({ perf_cut: "Perf cut", direct: "Direct" });
export const isDirectAdVideo = (video) => video?.video_type === AD_VIDEO_TYPE.DIRECT;

export const WORKFLOWS = {

  // Approval: the SAME status machine runs at every stage (approval_stage), in this order:
  //   Pending → Soft Approval → Negotiation → Service Aligned & Scripting → Shoot Aligned & Draft
  // At each stage: the POC sends it for approval, the influencer lead approves it or sends it back.
  //   <stage> · Pending / Changes Requested ──POC: Sent for approval──► <stage> · Sent for approval
  //   <stage> · Sent for approval ──Lead: Approved──► <next stage> · Pending
  //                               ──Lead: Changes Requested──► <stage> · Changes Requested
  //   Sending from the Pending stage puts it at Soft Approval · Sent for approval.
  //   Approved on the LAST stage stays there (Shoot Aligned & Draft · Approved): its posts can go live.
  //   Dropped (lead only) at any stage; revived (lead) → <same stage> · Changes Requested.
  //   A campaign with a live post can no longer be dropped (drop its pending posts instead).
  approval: {
    stageKey:   "approval_stage",
    statusKey:  "approval_status",
    historyKey: "approval_history",
    sentToKey:  "approval_sent_to",          // influencer lead it was last sent to
    default:    "Pending",
    STAGES: APPROVAL_STAGES,
    FLOW: {
      "Pending":           { by: ["influencer"],      next: ["Sent for approval"] },
      "Sent for approval": { by: ["influencer_lead"], next: ["Approved", "Changes Requested"], fields: ["sent_to"] },
      "Changes Requested": { by: ["influencer"],      next: ["Sent for approval"] },
      "Approved":          {},   // moves to the next stage at once; final on the last stage
      "Dropped":           { by: ["influencer_lead"], next: ["Changes Requested"] },   // revive
    },
    // Reachable from every status that is not final (and not Dropped itself), by these roles.
    anyStage: { to: ["Dropped"], by: ["influencer_lead"] },
    // What each stage asks for when it is sent for approval, and where it is saved:
    //   post     = on every post (campaign_posts), e.g. the fees; the campaign shows their totals
    //   campaign = on the campaign (influencer_campaigns)
    // These fields can be changed only while it is the POC's turn at (or before) their stage.
    STAGE_FIELDS: {
      "Negotiation":                 { post: ["influencer_fee", "agency_fee", "other_cost"], required: ["influencer_fee"] },
      "Service Aligned & Scripting": { campaign: ["script_link"] },
      "Shoot Aligned & Draft":       { campaign: ["draft_link"], required: ["draft_link"] },
    },
  },

  // Post status: Pending → Live (the POC, once the campaign's draft is approved: Live date + Video link)
  //              Pending → Dropped (influencer lead) → Pending (revive). Live is final.
  post: {
    statusKey: "post_status",
    default:   "Pending",
    FLOW: {
      "Pending": { next: { "Live": ["influencer"], "Dropped": ["influencer_lead"] } },
      "Live":    {},
      "Dropped": { next: { "Pending": ["influencer_lead"] } },
    },
    LIVE_FIELDS: ["live_date", "video_link"],
  },

  // Ad Video Status.
  // Perf cut (FLOW): the editor makes the video, the influencer lead approves it, the perf team puts it live.
  //   Pending → WIP → Sent for approval → Sent for performance → Live (final)
  //                          ↓                    ↓
  //                  Changes Requested         Rejected       (both go back to the editor: → WIP)
  // Direct (DIRECT_FLOW): starts at Sent for performance with the influencer's Meta Ads Code.
  //   Sent for performance → Live (final);  Rejected → the influencer lead fixes the code → Sent for performance
  // Dropped can be revived by the influencer lead (or admin) while the campaign is Approved / Live:
  //   perf cut → Changes Requested (back to its editor); Direct → Sent for performance (sent again, email included).
  // `by` = who acts AT that status. Meta Ads Name / Perf Live Date can also be changed on their own: canEditAdsDetails.
  video: {
    statusKey:  "video_status",
    historyKey: "video_status_history",
    sentToKey:  "editor_approval_sent_to",  // influencer lead it was last sent for approval to (not the editor)
    default:    "Pending",
    FLOW: {
      "Pending":              { by: ["editor"],          next: ["WIP"] },
      "WIP":                  { by: ["editor"],          next: ["Sent for approval"] },
      "Sent for approval":    { by: ["influencer_lead"], next: ["Sent for performance", "Changes Requested"], fields: ["sent_to", "editor_output_url"] },
      "Changes Requested":    { by: ["editor"],          next: ["WIP"] },
      "Editor Changed":       { by: ["editor"],          next: ["WIP"], fields: ["new_editor_id"] },
      "Sent for performance": { by: ["perf_team"],       next: ["Live", "Rejected"] },
      "Live":                 { fields: ["per_live_date"], needsAtLeastOneOf: ["meta_ads_name"] },   // final
      "Rejected":             { by: ["editor"],          next: ["WIP"] },
      "Dropped":              { by: ["influencer_lead"], next: ["Changes Requested"] },
    },
    DIRECT_FLOW: {
      "Sent for performance": { by: ["perf_team"],       next: ["Live", "Rejected"], fields: ["meta_ads_code"] },
      "Live":                 { fields: ["per_live_date"], needsAtLeastOneOf: ["meta_ads_name"] },   // final
      "Rejected":             { by: ["influencer_lead"], next: ["Sent for performance"] },
      "Dropped":              { by: ["influencer_lead"], next: ["Sent for performance"] },
    },
    // Reachable from every status that is not final (and not Dropped itself), by these roles. "Editor Changed"
    // only while the video is with the editor (nextVideoStages), "Dropped" at any status before Live.
    anyStage: { to: ["Editor Changed", "Dropped"], by: ["influencer_lead"] },
  },
};

/* ---- helpers: same for both workflows (approval, video), just pass the key ---- */

const toRoles = (roles) => (Array.isArray(roles) ? roles : roles ? [roles] : []);

// The statuses an item can go through: a Direct ad video has its own, shorter flow.
export const flowFor = (item, key) =>
  (key === "video" && isDirectAdVideo(item) ? WORKFLOWS.video.DIRECT_FLOW : WORKFLOWS[key].FLOW);

// Current stage = the status FIELD (same value the table shows);
// history is only the audit log, used as a fallback if the field is empty.
export const currentStage = (c, key) => {
  const wf = WORKFLOWS[key];
  return c[wf.statusKey] || c[wf.historyKey]?.at(-1)?.status || wf.default;
};

// Status filter options of a workflow, in workflow order.
export const statusOptions = (key) => Object.keys(WORKFLOWS[key].FLOW);

// A stage with no `next` is final: nothing more can change (e.g. ad video Live). Dropped is not final: it can be revived.
export const isFinalStage = (c, key) => {
  const stage = currentStage(c, key);
  return Boolean(stage) && !(flowFor(c, key)[stage]?.next?.length);
};

// The workflow's `anyStage` statuses THIS user can choose now ([] when the stage is final or Dropped, or the role may not).
const anyStagesFor = (c, key, roles) => {
  const { anyStage } = WORKFLOWS[key];
  const stage = currentStage(c, key);
  const step = flowFor(c, key)[stage] ?? {};
  const userRoles = toRoles(roles);
  if (!anyStage || !step.next?.length || stage === APPROVAL_STATUS.DROPPED) return [];
  return userRoles.includes(ADMIN_ROLE) || anyStage.by.some((r) => userRoles.includes(r)) ? anyStage.to : [];
};

// Statuses THIS user can choose next (empty list = no actions for their role).
export const nextStages = (c, key, roles) => {
  const step = flowFor(c, key)[currentStage(c, key)] ?? {};
  const userRoles = toRoles(roles);
  const canAct = userRoles.includes(ADMIN_ROLE) || (step.by ?? []).some((r) => userRoles.includes(r));
  const stages = canAct ? [...(step.next ?? [])] : [];
  const all = [...new Set([...stages, ...anyStagesFor(c, key, userRoles)])]; // a status in both lists shows once
  return key === "approval" ? approvalDropRules(c, all, userRoles) : all;
};

// Approval: Dropped is allowed until the first post goes live, also once the draft is approved
// (Shoot Aligned & Draft · Approved has no next step, so `anyStage` alone would not offer it).
function approvalDropRules(c, statuses, roles) {
  if (hasLivePost(c)) return statuses.filter((s) => s !== APPROVAL_STATUS.DROPPED);
  const canDrop = roles.includes(ADMIN_ROLE) || WORKFLOWS.approval.anyStage.by.some((r) => roles.includes(r));
  if (canDrop && canGoLive(c) && !statuses.includes(APPROVAL_STATUS.DROPPED)) return [...statuses, APPROVAL_STATUS.DROPPED];
  return statuses;
}

/* ---- Ad Videos: the "video" workflow runs on an ad video, approval on the campaign ---- */

// Who may add ad videos and assign their editors.
export const canManageAdVideos = (roles) => toRoles(roles).some((r) => r === ADMIN_ROLE || r === "influencer_lead");

// Editing is done (approved by the influencer lead) from "Sent for performance" on.
export const EDITING_DONE_STATUSES = [VIDEO_STATUS.SENT_FOR_PERFORMANCE, VIDEO_STATUS.LIVE];
// The note and the first editor can no longer be changed in Ad Videos once editing is done or the video is dropped.
export const isAdVideoLocked = (video) =>
  [...EDITING_DONE_STATUSES, VIDEO_STATUS.DROPPED].includes(currentStage(video, "video"));

// Ads details: the perf team changes the Meta Ads Name and Perf Live Date; the video's source is below.
export const ADS_FIELD_MAX = 200;
export const canEditAdsDetails = (video, roles) =>
  EDITING_DONE_STATUSES.includes(currentStage(video, "video")) && toRoles(roles).some((r) => r === ADMIN_ROLE || r === "perf_team");
// The video's source: the Editor Output URL of a perf cut, the Meta Ads Code of a Direct video. Until the
// video is Live or Dropped, the people who make or own the video can change it (never the perf team, who only
// uses it). A change sends no email: a Rejected video goes through the flow again.
const ROLES_THAT_EDIT_ANY_VIDEO_SOURCE = [ADMIN_ROLE, "influencer_lead", "influencer"];
export const VIDEO_SOURCE_MAX = 2000;
export const videoSourceFieldFor = (video) => (isDirectAdVideo(video) ? "meta_ads_code" : "editor_output_url");
export const canEditVideoSource = (video, user) => {
  if ([VIDEO_STATUS.LIVE, VIDEO_STATUS.DROPPED].includes(currentStage(video, "video"))) return false;
  const roles = toRoles(user?.roles ?? user?.role);
  if (roles.some((role) => ROLES_THAT_EDIT_ANY_VIDEO_SOURCE.includes(role))) return true;
  const isAssignedEditorOfThisPerfCut = !isDirectAdVideo(video) && roles.includes("editor")
    && video.editor_assigned_to_id != null && String(user?.id) === String(video.editor_assigned_to_id);
  return isAssignedEditorOfThisPerfCut;
};
const STATUSES_WHERE_PERF_CUT_NEEDS_ITS_OUTPUT_URL = [VIDEO_STATUS.SENT_FOR_APPROVAL, VIDEO_STATUS.SENT_FOR_PERFORMANCE];
export function checkVideoSource(value, video) {
  const field = videoSourceFieldFor(video);
  const label = FIELD_LABELS[field];
  const source = String(value ?? "").trim();
  const maxLength = field === "meta_ads_code" ? ADS_FIELD_MAX : VIDEO_SOURCE_MAX;
  if (source.length > maxLength) throw new Error(`${label} can be at most ${maxLength} characters.`);
  if (!source && field === "meta_ads_code") throw new Error("A Direct ad video needs its Meta Ads Code.");
  if (!source && STATUSES_WHERE_PERF_CUT_NEEDS_ITS_OUTPUT_URL.includes(currentStage(video, "video"))) {
    throw new Error(`The ${label} cannot be cleared once the video is sent for approval.`);
  }
  return source;
}

// Every Ads details field this user can change on this video now ([] = read only).
export const adVideoFieldsUserCanEdit = (video, user) => [
  ...(canEditVideoSource(video, user) ? [videoSourceFieldFor(video)] : []),
  ...(canEditAdsDetails(video, user?.roles ?? user?.role) ? ["meta_ads_name", "per_live_date"] : []),
];

export function checkAdsDetails({ meta_ads_name, meta_ads_code, per_live_date }, video) {
  const name = String(meta_ads_name ?? "").trim();
  const code = String(meta_ads_code ?? "").trim();
  const date = String(per_live_date ?? "").trim();
  const status = currentStage(video, "video");
  if (status === VIDEO_STATUS.LIVE && !name) throw new Error("A Live ad needs the Meta Ads Name.");
  if (name.length > ADS_FIELD_MAX || code.length > ADS_FIELD_MAX) throw new Error(`Meta Ads Name and Meta Ads Code can be at most ${ADS_FIELD_MAX} characters.`);
  if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error("Perf Live Date must be a date.");
  if (!date && status === VIDEO_STATUS.LIVE) throw new Error("Perf Live Date is required while the ad is Live.");
  return { meta_ads_name: name, meta_ads_code: code, per_live_date: date };
}

// Statuses THIS user can choose next on an ad video. Like nextStages, plus:
//   • while the video is with the editor, its steps belong to the assigned editor (admin can help),
//     and a video without an editor can only be dropped;
//   • "Editor Changed" only while the video is with the editor, it has an editor to replace and its
//     campaign is Approved / Live;
//   • "Dropped" (`anyStage`) does not depend on who the editor is: the influencer lead can drop any video before Live.
//   • a Dropped video can be revived only while its campaign is not Dropped.
export const nextVideoStages = (video, key, user) => {
  const roles = toRoles(user?.roles ?? user?.role);
  const all = nextStages(video, key, roles);
  if (key !== "video") return all;
  if (currentStage(video, key) === VIDEO_STATUS.DROPPED && !isCampaignActiveStatus(video.campaign_approval_status)) return [];
  const changeTo = VIDEO_STATUS.EDITOR_CHANGED;
  const step = flowFor(video, key)[currentStage(video, key)] ?? {};
  const withEditor = Boolean(step.by?.includes("editor"));
  const always = anyStagesFor(video, key, roles).filter((s) => s !== changeTo);
  const canChange = withEditor && all.includes(changeTo) && video.editor_assigned_to_id && isCampaignActiveStatus(video.campaign_approval_status);
  const change = canChange ? [changeTo] : [];
  const stages = all.filter((s) => s !== changeTo);
  if (!withEditor) return stages;
  const isAdmin = roles.includes(ADMIN_ROLE);
  if (!video.editor_assigned_to_id) return always;
  const isOwn = isAdmin || String(user?.id) === String(video.editor_assigned_to_id);
  return [...(isOwn ? stages : always), ...change];
};

// Counts of a campaign's ad videos. Dropped videos are left out of the total.
// ready = editing done (Sent for performance or Live), live = the ad is Live.
export const adVideoCounts = (videos = []) => {
  const active = videos.filter((v) => v.video_status !== VIDEO_STATUS.DROPPED);
  return {
    total: active.length,
    ready: active.filter((v) => EDITING_DONE_STATUSES.includes(v.video_status)).length,
    live: active.filter((v) => v.video_status === VIDEO_STATUS.LIVE).length,
  };
};

export const canTransition = (c, key, to, roles) => nextStages(c, key, roles).includes(to);

// The stage field that means "Send to" (a person, not a campaign column).
export const SEND_TO_FIELD = "sent_to";

// Labels for stage `fields` (used in error messages and by the dialog inputs).
export const FIELD_LABELS = { sent_to: "Send to", live_date: "Live date", video_link: "Video link",
  influencer_fee: "Influencer fee", agency_fee: "Agency fee", other_cost: "Other cost", script_link: "Script link", draft_link: "Draft link",
  editor_output_url: "Editor output URL", meta_ads_code: "Meta Ads Code", meta_ads_name: "Meta Ads Name", per_live_date: "Perf Live Date", new_editor_id: "New editor" };

// Every field asked for when moving INTO `to` ([] when none), e.g. approval "Live" → ["live_date", "video_link"].
// Pass the item when it can be a Direct ad video, which has its own flow.
const stepOf = (key, to, item) => (item ? flowFor(item, key) : WORKFLOWS[key]?.FLOW)?.[to] ?? {};
export const stageFieldsFor = (key, to, item) => [...(stepOf(key, to, item).fields ?? [])];
// Fields of which at least one must be filled, now or already saved (perf cut "Live" → the Meta Ads Name).
export const fieldsNeedingAtLeastOneFilledFor = (key, to, item) => [...(stepOf(key, to, item).needsAtLeastOneOf ?? [])];
export const requiredStageFieldsFor = (key, to, item) =>
  stageFieldsFor(key, to, item).filter((field) => !fieldsNeedingAtLeastOneFilledFor(key, to, item).includes(field));

// Only the campaign columns among them (everything except "sent_to"), e.g. "Live" → live_date, video_link.
export const campaignFieldsFor = (key, to, item) => stageFieldsFor(key, to, item).filter((f) => f !== SEND_TO_FIELD);

// Roles the "Send to" person must have when moving to `to` (the stage's `by` roles),
// or null when that stage does not list "sent_to" in its fields.
export const sendToRoles = (key, to) => {
  const stage = WORKFLOWS[key]?.FLOW[to];
  return stageFieldsFor(key, to).includes(SEND_TO_FIELD) ? [...(stage.by ?? [])] : null;
};

// "Approved" = the campaign got through every stage: its draft is approved (Shoot Aligned & Draft ·
// Approved), whether or not its posts are live yet.
export const isApproved = (c) => canGoLive(c);
// Ad videos can be worked on (editor changed, revived, put live) while the campaign is not Dropped.
export const isCampaignActiveStatus = (status) => Boolean(status) && status !== APPROVAL_STATUS.DROPPED;

// ---- Pipeline Summary groupings: the ONE place that says which statuses each count includes ----
// Every status of a workflow is in exactly one group, so the groups always add up to the total.
// Adding a status to a FLOW above? Add it to one group here too.
// Approval: a campaign with a live post is in "live" (statusGroup), whatever its status.
export const STATUS_GROUPS = {
  approval: [
    { key: "with_poc",        label: "Pending with POC",   statuses: ["Pending", "Changes Requested"], tip: "Pending or Changes Requested at any stage: the POC has to act." },
    { key: "sent",            label: "Sent for approval", statuses: ["Sent for approval"],            tip: "Sent for approval at any stage: with the influencer lead." },
    { key: "waiting_live",    label: "Approved, not live", statuses: ["Approved"],                    tip: "The draft is approved, but no post is live yet." },
    { key: "live",            label: "Live",              statuses: [],                               tip: "At least one of the campaign's posts is live." },
    { key: "dropped",         label: "Dropped",           statuses: ["Dropped"],                      tip: "Dropped at any stage." },
  ],
  video: [
    { key: "pending",         label: "To do",             statuses: ["Pending", "Changes Requested", "Editor Changed", "Rejected"], tip: "Ad Video Status is Pending, Changes Requested, Editor Changed or Rejected: not started, sent back by the lead or the perf team, or given to a new editor." },
    { key: "wip",             label: "In progress",       statuses: ["WIP"],                          tip: "WIP: the editor is working on it." },
    { key: "with_lead",       label: "Sent for approval", statuses: ["Sent for approval"],            tip: "Sent to the influencer lead for approval." },
    { key: "closed",          label: "Completed",         statuses: ["Sent for performance", "Live"], tip: "Sent for performance or Live: editing is done." },
    { key: "dropped",         label: "Dropped",           statuses: ["Dropped"],                      tip: "The ad video was dropped." },
  ],
};

// Group key a campaign falls in for a workflow, e.g. statusGroup(c, "approval") → "with_poc".
export const statusGroup = (c, key) => {
  const stage = currentStage(c, key);
  if (key === "approval" && stage !== APPROVAL_STATUS.DROPPED && isLive(c)) return "live";
  return STATUS_GROUPS[key]?.find((g) => g.statuses.includes(stage))?.key ?? null;
};

// An ad video the perf team can put live now: it is "Sent for performance" and its campaign is
// not Dropped (a campaign can be dropped after its video was edited).
export const isReadyToGoLive = (video) =>
  currentStage(video, "video") === VIDEO_STATUS.SENT_FOR_PERFORMANCE && isCampaignActiveStatus(video.campaign_approval_status);

// Ad Rights Expiry Date ("YYYY-MM-DD") of an ad video: influencer live date + ad rights days, e.g. 2026-12-01 + 30 → 2026-12-31.
// `live_date` is the campaign's (the influencer's post), not per_live_date (the ad on Meta).
// "" when either value is missing (0 days = no rights) or the video is dropped. Never stored, so it cannot go out of date.
// Worked out in UTC calendar days, so a time zone cannot move it.
const DAY_MS = 24 * 60 * 60 * 1000;
export const adRightsExpiry = (video) => {
  const days = Number(video.ad_rights_days);
  const liveDate = String(video.live_date ?? "");
  if (currentStage(video, "video") === VIDEO_STATUS.DROPPED || !(days > 0) || !/^\d{4}-\d{2}-\d{2}$/.test(liveDate)) return "";
  const expiry = new Date(Date.parse(`${liveDate}T00:00:00Z`) + days * DAY_MS);
  return Number.isNaN(expiry.getTime()) ? "" : expiry.toISOString().slice(0, 10);
};

// Days from today (this computer's calendar date) to the expiry date: 0 = expires today, negative = expired.
export const daysUntil = (date, now = new Date()) =>
  Math.round((Date.parse(`${date}T00:00:00Z`) - Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) / DAY_MS);

// A campaign is live when at least one of its posts is (a slim row has only the counts).
export const isLive = (c) => postLiveCounts(c).live > 0;
// A campaign's ads are live when at least one of its ad videos is (a row without ad_videos is one ad video).
export const isAdsLive = (c) => (c.ad_videos ? c.ad_videos.some((v) => v.video_status === VIDEO_STATUS.LIVE) : c.video_status === VIDEO_STATUS.LIVE);
// "In approval pipeline": still moving through approval (With POC + Sent for approval).
export const IN_APPROVAL_PIPELINE = ["Pending", "Changes Requested", "Sent for approval"];
export const inApprovalPipeline = (c) => IN_APPROVAL_PIPELINE.includes(currentStage(c, "approval"));

// The history since the last time the item itself was dropped. Approval history also holds the
// posts' steps (rows with a post_id): a dropped POST is not a dropped campaign.
export const historySinceLastDrop = (history = []) =>
  history.slice(history.findLastIndex((h) => h.status === APPROVAL_STATUS.DROPPED && !h.post_id) + 1);
// The campaign's own approval steps (no post steps).
export const campaignSteps = (history = []) => history.filter((h) => !h.post_id);

// A step that sends the work back to the doer, per workflow (counted as "Sent back").
// Ad video: Changes Requested (influencer lead) or Rejected (perf team), both back to the editor.

export const isSendBack = (key, previousStatus, status) => {
  if (key === "approval") return status === "Changes Requested";
  if (key === "video") return status === VIDEO_STATUS.CHANGES_REQUESTED || status === VIDEO_STATUS.REJECTED;
  return false;
};

// People who can be picked in "Send to": users (from GET /users/roles: { user_id, name, roles })
// with one of the required roles. Admins are listed only if they also have that role.
export const sendToOptions = (users, key, to) => {
  const roles = sendToRoles(key, to);
  if (!roles) return [];
  return (users ?? []).filter((u) => toRoles(u.roles).some((r) => roles.includes(r)));
};

// returns the fields to persist (append-only) → hand to updateCampaign(index, updates)
export function addActivity(c, key, { to, comment, user, roles, role, sent_to, ...extra }) {
  const wf = WORKFLOWS[key];
  const userRoles = roles ?? role;                 // accept `roles` (array) or legacy `role` (string)
  if (!comment?.trim())                      throw new Error("Comment required");
  if (!canTransition(c, key, to, userRoles)) throw new Error(`You cannot set "${to}" from "${currentStage(c, key)}"`);
  const values = { ...extra, [SEND_TO_FIELD]: sent_to };   // every stage field, "Send to" included
  const missingField = requiredStageFieldsFor(key, to, c).find((f) => !String(values[f] ?? "").trim());
  if (missingField)                           throw new Error(`${FIELD_LABELS[missingField] ?? missingField} is required for "${to}"`);
  const fieldsNeedingOneFilled = fieldsNeedingAtLeastOneFilledFor(key, to, c);
  const valueGivenNowOrAlreadySaved = (field) => String(values[field] ?? c[field] ?? "").trim();
  if (fieldsNeedingOneFilled.length && !fieldsNeedingOneFilled.some(valueGivenNowOrAlreadySaved)) {
    const labels = fieldsNeedingOneFilled.map((field) => FIELD_LABELS[field] ?? field);
    throw new Error(labels.length === 1
      ? `"${to}" needs the ${labels[0]}: save it in Ads details first.`
      : `"${to}" needs the ${labels.join(" or the ")} (at least one of them).`);
  }
  if (to === APPROVAL_STATUS.APPROVED && historySinceLastDrop(c[wf.historyKey]).some((h) => h.status === APPROVAL_STATUS.APPROVED))
                                        throw new Error("Already approved once");

  const entry = { user, comment: comment.trim(), status: to, created_at: new Date().toISOString() };
  (wf.extraFields ?? []).forEach((f) => { entry[f] = extra[f]; });

  const updates = { [wf.statusKey]: to, [wf.historyKey]: [...(c[wf.historyKey] ?? []), entry] };
  (wf.extraFields ?? []).forEach((f) => { if (extra[f] !== undefined) updates[f] = extra[f]; });
  campaignFieldsFor(key, to, c).forEach((f) => { updates[f] = String(extra[f]).trim(); });
  return updates;
}

/* ---- Approval stages ---- */

const stageIndex = (stage) => APPROVAL_STAGES.indexOf(stage);
// The campaign's stage (approval_stage); a campaign without one is at Pending.
export const currentApprovalStage = (c) => c?.[WORKFLOWS.approval.stageKey] || APPROVAL_STAGE.PENDING;
export const isLastApprovalStage = (stage) => stage === APPROVAL_STAGES.at(-1);
// What the table shows: "Negotiation · Sent for approval" ("Pending" for a new campaign).
export const approvalLabel = (c) => {
  const stage = currentApprovalStage(c);
  const status = currentStage(c, "approval");
  return stage === APPROVAL_STAGE.PENDING && status === APPROVAL_STATUS.PENDING ? APPROVAL_STATUS.PENDING : `${stage} · ${status}`;
};

// Where a step leads: { stage, status } of the campaign afterwards, and historyStage = the stage the
// step belongs to (written on its history row).
//   Sent for approval from the Pending stage → Soft Approval · Sent for approval
//   Approved (not the last stage)            → <next stage> · Pending   (history: the approved stage)
//   anything else                            → <same stage> · <status>
export function approvalStepResult(c, to) {
  const stage = currentApprovalStage(c);
  if (to === APPROVAL_STATUS.SENT_FOR_APPROVAL && stage === APPROVAL_STAGE.PENDING) {
    return { stage: APPROVAL_STAGE.SOFT_APPROVAL, status: to, historyStage: APPROVAL_STAGE.SOFT_APPROVAL };
  }
  if (to === APPROVAL_STATUS.APPROVED && !isLastApprovalStage(stage)) {
    return { stage: APPROVAL_STAGES[stageIndex(stage) + 1], status: APPROVAL_STATUS.PENDING, historyStage: stage };
  }
  return { stage, status: to, historyStage: stage };
}

// The fields of a stage ({ post?, campaign?, required? }), and the ones a step asks for: only
// "Sent for approval" asks (the POC sends that stage's values for review).
export const stageFieldsOf = (stage) => WORKFLOWS.approval.STAGE_FIELDS[stage] ?? {};
export const approvalStepFields = (c, to) =>
  (to === APPROVAL_STATUS.SENT_FOR_APPROVAL ? stageFieldsOf(approvalStepResult(c, to).stage) : {});

// The stage each stage field belongs to, e.g. influencer_fee → Negotiation.
export const STAGE_OF_FIELD = Object.fromEntries(Object.entries(WORKFLOWS.approval.STAGE_FIELDS)
  .flatMap(([stage, f]) => [...(f.post ?? []), ...(f.campaign ?? [])].map((field) => [field, stage])));

// A stage field can be changed only while it is the POC's turn (Pending or Changes Requested) at its
// stage or an earlier one. Sent for approval, approved or Dropped → locked. Admin can always change it.
const POC_TURN = [APPROVAL_STATUS.PENDING, APPROVAL_STATUS.CHANGES_REQUESTED];
export function canEditStageField(c, field, roles) {
  const fieldStage = STAGE_OF_FIELD[field];
  if (!fieldStage || toRoles(roles).includes(ADMIN_ROLE)) return true;
  return stageIndex(currentApprovalStage(c)) <= stageIndex(fieldStage) && POC_TURN.includes(currentStage(c, "approval"));
}
// Posts carry the fees, so posts can be added or removed only while the fees can change.
export const canChangePostList = (c, roles) => canEditStageField(c, "influencer_fee", roles);

const blankValue = (v) => v === "" || v === null || v === undefined;
// A fee as a number (null when blank); throws on text or a negative amount.
export function readFee(value, label) {
  if (blankValue(value)) return null;
  const n = Number(value);
  if (!Number.isFinite(n)) throw new Error(`${label} must be a number.`);
  if (n < 0) throw new Error(`${label} cannot be negative.`);
  return n;
}

// The checks for an approval step (the server runs the same ones). Returns approvalStepResult.
//   values = { script_link?, draft_link?, post_fees?: [{ post_id, influencer_fee, agency_fee, other_cost }] }
//   A post left out of post_fees keeps its saved fees (they are checked too).
export function checkApprovalActivity(c, { to, comment, roles, sent_to, values = {} }) {
  if (!String(comment ?? "").trim()) throw new Error("Comment required");
  if (!canTransition(c, "approval", to, roles)) {
    throw new Error(`You cannot set "${to}" from "${approvalLabel(c)}"`);
  }
  if (sendToRoles("approval", to) && blankValue(sent_to)) throw new Error(`Send to is required for "${to}"`);
  const fields = approvalStepFields(c, to);
  for (const field of fields.campaign ?? []) {
    if ((fields.required ?? []).includes(field) && !String(values[field] ?? "").trim()) {
      throw new Error(`${FIELD_LABELS[field]} is required for "${to}"`);
    }
  }
  if (fields.post) {
    const posts = activePosts(c);
    if (!posts.length) throw new Error("Add at least one post before sending the fees for approval.");
    const given = new Map((values.post_fees ?? []).map((p) => [String(p.post_id), p]));
    for (const post of posts) {
      const fees = given.get(String(post.id)) ?? post;
      for (const field of fields.post) {
        const where = `Post ${post.post_no ?? ""}: ${FIELD_LABELS[field]}`;
        if (readFee(fees[field], where) === null && (fields.required ?? []).includes(field)) throw new Error(`${where} is required.`);
      }
    }
  }
  const stage = currentApprovalStage(c);
  if (to === APPROVAL_STATUS.APPROVED && historySinceLastDrop(c[WORKFLOWS.approval.historyKey])
    .some((h) => !h.post_id && h.status === APPROVAL_STATUS.APPROVED && h.stage === stage)) {
    throw new Error("Already approved once at this stage");
  }
  return approvalStepResult(c, to);
}

/* ---- Posts: each post goes live on its own ---- */

const postStatusOf = (post) => post?.post_status || POST_STATUS.PENDING;
// The posts that count (Dropped posts are left out of totals and live counts).
export const activePosts = (c) => (c?.posts ?? []).filter((p) => postStatusOf(p) !== POST_STATUS.DROPPED);
// { total, live } of the posts that count. A slim row (no `posts`) carries posts_total / posts_live.
export function postLiveCounts(c) {
  if (!Array.isArray(c?.posts)) return { total: Number(c?.posts_total) || 0, live: Number(c?.posts_live) || 0 };
  const active = activePosts(c);
  return { total: active.length, live: active.filter((p) => postStatusOf(p) === POST_STATUS.LIVE).length };
}
export function hasLivePost(c) {
  return postLiveCounts(c).live > 0;
}
// "Not live", "Live 1 of 3" or "All live".
export function liveLabel(c) {
  const { total, live } = postLiveCounts(c);
  if (!live) return "Not live";
  return live >= total ? "All live" : `Live ${live} of ${total}`;
}
// Posts can go live once the draft is approved (the last stage, Approved).
export function canGoLive(c) {
  return isLastApprovalStage(currentApprovalStage(c)) && currentStage(c, "approval") === APPROVAL_STATUS.APPROVED;
}

// What THIS user can do with a post now: ["Live", "Dropped"], ["Pending"] (revive) or [].
// Nothing while the campaign is Dropped; "Live" only once the draft is approved.
export function postActions(post, c, roles) {
  if (currentStage(c, "approval") === APPROVAL_STATUS.DROPPED) return [];
  const userRoles = toRoles(roles);
  const isAdmin = userRoles.includes(ADMIN_ROLE);
  const next = WORKFLOWS.post.FLOW[postStatusOf(post)]?.next ?? {};
  return Object.entries(next)
    .filter(([to, by]) => (isAdmin || by.some((r) => userRoles.includes(r))) && (to !== POST_STATUS.LIVE || canGoLive(c)))
    .map(([to]) => to);
}

// The checks for a post step (the server runs the same ones). "Live" needs its Live date + Video link.
export function checkPostActivity(post, c, { to, comment, roles, live_date, video_link }) {
  if (!String(comment ?? "").trim()) throw new Error("Comment required");
  if (!postActions(post, c, roles).includes(to)) {
    if (to === POST_STATUS.LIVE && !canGoLive(c)) throw new Error("Posts can go live once the campaign's draft is approved.");
    throw new Error(`You cannot set this post to "${to}" from "${postStatusOf(post)}".`);
  }
  if (to === POST_STATUS.LIVE) {
    const date = String(live_date ?? "").trim();
    if (!date) throw new Error("Live date is required.");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error("Live date must be a date (YYYY-MM-DD).");
    if (!String(video_link ?? "").trim()) throw new Error("Video link is required.");
  }
}

// UI config for the status-activity dialog (labels + which optional fields to show).
// Shared single source — used by Editing & Go-Live, Home (Ad Videos) and Pipeline Summary.
export const STATUS_DIALOG_CONFIG = {
  video: {
    title: "Ad Video Status",
    subtitle: "Ad video activity",
    statusKey: "video_status",
    historyKey: "video_status_history",
    statusLabel: "Ad Video Status",
    hasDate: true,
    dateKey: "per_live_date",
    dateLabel: "Perf Live Date",
    urlKey: "editor_output_url",
    urlLabel: "Editor output URL",
    codeKey: "meta_ads_code",
    codeLabel: "Meta Ads Code",
  },
};
