export const ADMIN_ROLE = "admin";

// Every status, by name: use these instead of writing the text again.
export const APPROVAL_STATUS = Object.freeze({
  PENDING: "Pending", SENT_FOR_APPROVAL: "Sent for approval", CHANGES_REQUESTED: "Changes Requested",
  APPROVED: "Approved", LIVE: "Live", REJECTED: "Rejected", DROPPED: "Dropped",
});
export const EDITOR_STATUS = Object.freeze({
  PENDING: "Pending", WIP: "WIP", SENT_FOR_APPROVAL: "Sent for approval", CHANGES_REQUESTED: "Changes Requested",
  EDITOR_CHANGED: "Editor Changed", CLOSED: "Closed", DROPPED: "Dropped",
});
export const PERF_STATUS = Object.freeze({ PENDING: "Pending", LIVE: "Live", REJECTED: "Rejected", DROPPED: "Dropped" });

export const WORKFLOWS = {

  approval: {
    statusKey:  "approval_status",
    historyKey: "approval_history",
    sentToKey:  "approval_sent_to",          // influencer lead it was last sent to
    default:    "Pending",
    FLOW: {
      "Pending":           { by: ["influencer"],      next: ["Sent for approval", "Dropped"] },
      "Sent for approval": { by: ["influencer_lead"], next: ["Approved", "Changes Requested", "Rejected", "Dropped"], fields: ["sent_to"] },
      "Changes Requested": { by: ["influencer"],      next: ["Sent for approval", "Dropped"] },
      "Approved":          { by: ["influencer"],      next: ["Live", "Dropped"] },   // "Locked" = Approved
      "Live":      { fields: ["live_date", "video_link"] },   // the influencer's post is live
      "Rejected":  {},
      "Dropped":   {},
    },
    // Reachable from every stage that is not final, by these roles (whoever acts at that stage).
    anyStage: { to: ["Dropped"], by: ["influencer_lead"] },
  },

  editor: {
    statusKey:   "editor_status",
    historyKey:  "editor_status_history",
    sentToKey:   "editor_approval_sent_to",  // influencer lead it was last sent to (not editor_assigned_to)
    default:     "Pending",
    extraFields: ["editor_output_url"],     // captured with every editor-status activity
    FLOW: {
      "Pending":           { by: ["editor"],      next: ["WIP", "Dropped"] },
      "WIP":               { by: ["editor"],      next: ["Sent for approval", "Dropped"] },
      "Sent for approval": { by: ["influencer_lead"], next: ["Closed", "Changes Requested", "WIP", "Dropped"], fields: ["sent_to", "editor_output_url"] },
      "Changes Requested": { by: ["editor"],      next: ["WIP", "Dropped"] },
      "Editor Changed":    { by: ["editor"],      next: ["WIP", "Dropped"], fields: ["new_editor_id"] },
      "Closed":  {},
      "Dropped": {},
    },
    // Reachable from every stage that is not final, by these roles (whoever acts at that stage).
    anyStage: { to: ["Editor Changed","Dropped"], by: ["influencer_lead"] },
  },

  perf: {
    statusKey:   "perf_team_status",
    historyKey:  "perf_team_history",
    default:     null,                              // no perf status / history until editing is Closed
    firstStatus: "Pending",                         // status perf starts at when it opens
    opensWhen: {
      workflow:     "editor",
      status:       "Closed",
      waitingLabel: "Waiting for editing",          // shown while editing is still in progress
      message:      "Perf team can act only after editor status is Closed.",
      startComment: "Editing closed – ready for perf team", // comment on perf's first history row
    },
    extraFields: ["per_live_date"],                 // also captures a date (ads_name / ads_code: canEditAdsDetails)
    FLOW: {
      "Pending":  { by: ["perf_team"], next: ["Live", "Rejected", "Dropped"] },
      "Live":     { by: ["perf_team"], next: ["Dropped"], fields: ["per_live_date"] },
      "Rejected": { by: ["perf_team"], next: ["Pending", "Dropped"] },
      "Dropped":  {},
    },
  },
};

/* ---- helpers: same for all three workflows, just pass the key ---- */

const toRoles = (roles) => (Array.isArray(roles) ? roles : roles ? [roles] : []);

// Current stage = the status FIELD (same value the table shows);
// history is only the audit log, used as a fallback if the field is empty.
export const currentStage = (c, key) => {
  const wf = WORKFLOWS[key];
  return c[wf.statusKey] || c[wf.historyKey]?.at(-1)?.status || wf.default;
};

// Has this workflow started for the campaign? Always true unless it has `opensWhen`
// (perf: only once editor status is Closed).
export const isWorkflowOpen = (c, key) => {
  const gate = WORKFLOWS[key]?.opensWhen;
  return !gate || currentStage(c, gate.workflow) === gate.status;
};

const NOT_APPLICABLE = "Not applicable";

// Label to show instead of the status while a workflow is not open, "" when it is open:
// "Waiting for editing" while the other workflow can still reach the opening status,
// "Not applicable" once it ended somewhere else (e.g. editor Dropped → perf never starts).
export const lockedLabel = (c, key) => {
  const gate = WORKFLOWS[key]?.opensWhen;
  if (!gate || isWorkflowOpen(c, key)) return "";
  const gateStep = WORKFLOWS[gate.workflow].FLOW[currentStage(c, gate.workflow)] ?? {};
  return gateStep.next?.length ? gate.waitingLabel : NOT_APPLICABLE;
};

// The status a table shows for a workflow: its locked label while it is not open, else its status.
export const shownStatus = (c, key) => lockedLabel(c, key) || currentStage(c, key) || "";

// Every value shownStatus can return, in workflow order (the options of a status filter).
export const statusOptions = (key) => {
  const { FLOW, opensWhen } = WORKFLOWS[key];
  const statuses = Object.keys(FLOW);
  return opensWhen ? [opensWhen.waitingLabel, ...statuses, NOT_APPLICABLE] : statuses;
};

// Workflows that start when workflow `key` moves to `to` (editor → Closed starts perf).
export const workflowsOpenedBy = (key, to) =>
  Object.keys(WORKFLOWS).filter((k) => WORKFLOWS[k].opensWhen?.workflow === key && WORKFLOWS[k].opensWhen.status === to);

// A stage with no `next` is final: nothing more can change (e.g. perf Dropped).
export const isFinalStage = (c, key) => {
  const stage = currentStage(c, key);
  return Boolean(stage) && !(WORKFLOWS[key].FLOW[stage]?.next?.length);
};

// The workflow's `anyStage` statuses THIS user can choose now ([] when the stage is final or the role may not).
const anyStagesFor = (c, key, roles) => {
  const { anyStage } = WORKFLOWS[key];
  const step = WORKFLOWS[key].FLOW[currentStage(c, key)] ?? {};
  const userRoles = toRoles(roles);
  if (!anyStage || !step.next?.length) return [];
  return userRoles.includes(ADMIN_ROLE) || anyStage.by.some((r) => userRoles.includes(r)) ? anyStage.to : [];
};

// Statuses THIS user can choose next (empty list = no actions for their role).
export const nextStages = (c, key, roles) => {
  if (!isWorkflowOpen(c, key)) return [];
  const step = WORKFLOWS[key].FLOW[currentStage(c, key)] ?? {};
  const userRoles = toRoles(roles);
  const canAct = userRoles.includes(ADMIN_ROLE) || (step.by ?? []).some((r) => userRoles.includes(r));
  const stages = canAct ? [...(step.next ?? [])] : [];
  return [...new Set([...stages, ...anyStagesFor(c, key, userRoles)])]; // a status in both lists shows once
};

/* ---- Ad Videos: the editor and perf workflows run on an ad video, approval on the campaign ---- */

// Who may add ad videos and assign their editors.
export const canManageAdVideos = (roles) => toRoles(roles).some((r) => r === ADMIN_ROLE || r === "influencer_lead");

// Ads details of an ad video (Ads Name, Ads Code, Perf Live Date): the perf team (and admin) can change
// them at ANY perf stage (Live and Dropped included) without changing the perf status, once perf has started.
// The ad goes live by its name, its code or both, so at least one of them must be filled in.
// While the ad is Live its Perf Live Date cannot be cleared (the "Live" step requires it).
export const ADS_FIELD_MAX = 200;
export const canEditAdsDetails = (video, roles) =>
  isWorkflowOpen(video, "perf") && toRoles(roles).some((r) => r === ADMIN_ROLE || r === "perf_team");
export function checkAdsDetails({ ads_name, ads_code, per_live_date }, perfStatus) {
  const name = String(ads_name ?? "").trim();
  const code = String(ads_code ?? "").trim();
  const date = String(per_live_date ?? "").trim();
  if (!name && !code) throw new Error("Fill in the Ads Name, the Ads Code or both: the ad goes live by at least one of them.");
  if (name.length > ADS_FIELD_MAX || code.length > ADS_FIELD_MAX) throw new Error(`Ads Name and Ads Code can be at most ${ADS_FIELD_MAX} characters.`);
  if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error("Perf Live Date must be a date.");
  if (!date && perfStatus === PERF_STATUS.LIVE) throw new Error("Perf Live Date is required while the ad is Live.");
  return { ads_name: name, ads_code: code, per_live_date: date };
}

// Statuses THIS user can choose next on an ad video. Like nextStages, plus: an editor's own steps
// belong to the assigned editor (admin can help), and a video without an editor can only be dropped.
// `anyStage` statuses do not depend on who the editor is, so the influencer lead can always drop an open video.
// "Editor Changed" needs an editor to replace and an Approved / Live campaign.
export const nextVideoStages = (video, key, user) => {
  const roles = toRoles(user?.roles ?? user?.role);
  const all = nextStages(video, key, roles);
  if (key !== "editor") return all;
  const changeTo = EDITOR_STATUS.EDITOR_CHANGED;
  const always = anyStagesFor(video, key, roles).filter((s) => s !== changeTo);
  const canChange = all.includes(changeTo) && video.editor_assigned_to_id && APPROVED_STAGES.includes(video.campaign_approval_status);
  const change = canChange ? [changeTo] : [];
  const stages = all.filter((s) => s !== changeTo);
  const step = WORKFLOWS[key].FLOW[currentStage(video, key)] ?? {};
  if (!step.by?.includes("editor")) return [...stages, ...change];
  const isAdmin = roles.includes(ADMIN_ROLE);
  if (!video.editor_assigned_to_id) return always;
  const isOwn = isAdmin || String(user?.id) === String(video.editor_assigned_to_id);
  return [...(isOwn ? stages : always), ...change];
};

// Counts of a campaign's ad videos. Dropped videos are left out of the total.
export const adVideoCounts = (videos = []) => {
  const active = videos.filter((v) => v.editor_status !== EDITOR_STATUS.DROPPED);
  return {
    total: active.length,
    ready: active.filter((v) => v.editor_status === EDITOR_STATUS.CLOSED).length,
    live: active.filter((v) => v.perf_team_status === PERF_STATUS.LIVE).length,
  };
};

export const canTransition = (c, key, to, roles) => nextStages(c, key, roles).includes(to);

// The stage field that means "Send to" (a person, not a campaign column).
export const SEND_TO_FIELD = "sent_to";

// Labels for stage `fields` (used in error messages and by the dialog inputs).
export const FIELD_LABELS = { sent_to: "Send to", live_date: "Live date", video_link: "Video link",
  editor_output_url: "Editor output URL", per_live_date: "Per live date", new_editor_id: "New editor" };

// Every field required when moving INTO `to` ([] when none):
// "Sent for approval" → ["sent_to"], approval "Live" → ["live_date", "video_link"].
export const stageFieldsFor = (key, to) => [...(WORKFLOWS[key]?.FLOW[to]?.fields ?? [])];

// Only the campaign columns among them (everything except "sent_to"), e.g. "Live" → live_date, video_link.
export const campaignFieldsFor = (key, to) => stageFieldsFor(key, to).filter((f) => f !== SEND_TO_FIELD);

// Roles the "Send to" person must have when moving to `to` (the stage's `by` roles),
// or null when that stage does not list "sent_to" in its fields.
export const sendToRoles = (key, to) => {
  const stage = WORKFLOWS[key]?.FLOW[to];
  return stageFieldsFor(key, to).includes(SEND_TO_FIELD) ? [...(stage.by ?? [])] : null;
};

// Approval stages that count as "approved" (Locked): a Live campaign was approved first.
export const APPROVED_STAGES = [APPROVAL_STATUS.APPROVED, APPROVAL_STATUS.LIVE];
export const isApproved = (c) => APPROVED_STAGES.includes(currentStage(c, "approval"));

// ---- Pipeline Summary groupings: the ONE place that says which statuses each count includes ----
// Every status of a workflow is in exactly one group, so the groups always add up to the total.
// Adding a status to a FLOW above? Add it to one group here too.
export const STATUS_GROUPS = {
  approval: [
    { key: "with_poc",        label: "Pending with POC",   statuses: ["Pending", "Changes Requested"], tip: "Approval is Pending or Changes Requested: the POC has to act." },
    { key: "sent",            label: "Sent for approval", statuses: ["Sent for approval"],            tip: "Approval is Sent for approval: with the influencer lead." },
    { key: "waiting_live",    label: "Approved, not live", statuses: ["Approved"],                    tip: "Approved, but the post is not live yet." },
    { key: "live",            label: "Live",              statuses: ["Live"],                         tip: "The influencer's post is live." },
    { key: "rejected",        label: "Rejected",          statuses: ["Rejected"],                     tip: "Rejected by the influencer lead." },
    { key: "dropped",         label: "Dropped",           statuses: ["Dropped"],                      tip: "Dropped at any stage, including after approval." },
  ],
  editor: [
    { key: "pending",         label: "To do",             statuses: ["Pending", "Changes Requested", "Editor Changed"], tip: "Editor status is Pending, Changes Requested or Editor Changed: not started, sent back, or given to a new editor." },
    { key: "wip",             label: "In progress",       statuses: ["WIP"],                          tip: "WIP: the editor is working on it." },
    { key: "with_lead",       label: "Sent for approval", statuses: ["Sent for approval"],            tip: "Sent to the influencer lead for approval." },
    { key: "closed",          label: "Completed",         statuses: ["Closed"],                       tip: "Closed: editing is done." },
    { key: "dropped",         label: "Dropped",           statuses: ["Dropped"],                      tip: "Editing was dropped." },
  ],
};

// Group key a campaign falls in for a workflow, e.g. statusGroup(c, "approval") → "with_poc".
export const statusGroup = (c, key) => {
  const stage = currentStage(c, key);
  return STATUS_GROUPS[key]?.find((g) => g.statuses.includes(stage))?.key ?? null;
};

// An ad video the perf team can put live now: editing is Closed, perf is Pending and its campaign is
// still approved (a campaign can be dropped after its video was edited).
export const isReadyToGoLive = (video) =>
  shownStatus(video, "perf") === PERF_STATUS.PENDING && APPROVED_STAGES.includes(video.campaign_approval_status);

// Ad Rights Expiry Date ("YYYY-MM-DD") of an ad video: influencer live date + ad rights days, e.g. 2026-12-01 + 30 → 2026-12-31.
// `live_date` is the campaign's (the influencer's post), not per_live_date (the ad on Meta).
// "" when either value is missing (0 days = no rights) or the video is dropped. Never stored, so it cannot go out of date.
// Worked out in UTC calendar days, so a time zone cannot move it.
const DAY_MS = 24 * 60 * 60 * 1000;
export const adRightsExpiry = (video) => {
  const days = Number(video.ad_rights_days);
  const liveDate = String(video.live_date ?? "");
  if ([PERF_STATUS.DROPPED, NOT_APPLICABLE].includes(shownStatus(video, "perf")) || !(days > 0) || !/^\d{4}-\d{2}-\d{2}$/.test(liveDate)) return "";
  const expiry = new Date(Date.parse(`${liveDate}T00:00:00Z`) + days * DAY_MS);
  return Number.isNaN(expiry.getTime()) ? "" : expiry.toISOString().slice(0, 10);
};

// Days from today (this computer's calendar date) to the expiry date: 0 = expires today, negative = expired.
export const daysUntil = (date, now = new Date()) =>
  Math.round((Date.parse(`${date}T00:00:00Z`) - Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) / DAY_MS);

export const isLive = (c) => currentStage(c, "approval") === APPROVAL_STATUS.LIVE;
// A campaign's ads are live when at least one of its ad videos is (a row without ad_videos is one ad video).
export const isAdsLive = (c) => (c.ad_videos ? c.ad_videos.some((v) => v.perf_team_status === PERF_STATUS.LIVE) : currentStage(c, "perf") === PERF_STATUS.LIVE);
// "In approval pipeline": still moving through approval (With POC + Sent for approval).
export const IN_APPROVAL_PIPELINE = ["Pending", "Changes Requested", "Sent for approval"];
export const inApprovalPipeline = (c) => IN_APPROVAL_PIPELINE.includes(currentStage(c, "approval"));

// A step that sends the work back to the doer, per workflow (counted as "Sent back").
// Editor: Changes Requested, or the influencer lead moving Sent for approval → WIP. Perf: Rejected.
export const isSendBack = (key, previousStatus, status) => {
  if (key === "approval") return status === "Changes Requested";
  if (key === "editor") return status === "Changes Requested" || (previousStatus === "Sent for approval" && status === "WIP");
  if (key === "perf") return status === "Rejected";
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
  if (!isWorkflowOpen(c, key))               throw new Error(wf.opensWhen.message);
  if (!comment?.trim())                      throw new Error("Comment required");
  if (!canTransition(c, key, to, userRoles)) throw new Error(`You cannot set "${to}" from "${currentStage(c, key)}"`);
  const values = { ...extra, [SEND_TO_FIELD]: sent_to };   // every stage field, "Send to" included
  const missingField = stageFieldsFor(key, to).find((f) => !String(values[f] ?? "").trim());
  if (missingField)                           throw new Error(`${FIELD_LABELS[missingField] ?? missingField} is required for "${to}"`);
  if (to === APPROVAL_STATUS.APPROVED && c[wf.historyKey]?.some((h) => h.status === APPROVAL_STATUS.APPROVED))
                                        throw new Error("Already approved once");

  const entry = { user, comment: comment.trim(), status: to, created_at: new Date().toISOString() };
  (wf.extraFields ?? []).forEach((f) => { entry[f] = extra[f]; });

  const updates = { [wf.statusKey]: to, [wf.historyKey]: [...(c[wf.historyKey] ?? []), entry] };
  (wf.extraFields ?? []).forEach((f) => { if (extra[f] !== undefined) updates[f] = extra[f]; });
  campaignFieldsFor(key, to).forEach((f) => { updates[f] = String(extra[f]).trim(); });
  return updates;
}

// UI config for the status-activity dialog (labels + which optional fields to show).
// Shared single source — used by EditingGoLive and Home.
export const STATUS_DIALOG_CONFIG = {
  editor: {
    title: "Editor status",
    subtitle: "Editing activity",
    statusKey: "editor_status",
    historyKey: "editor_status_history",
    statusLabel: "Editor status",
    hasDate: false,
    urlKey: "editor_output_url",
    urlLabel: "Editor output URL",
  },
  perf: {
    title: "Performance team status",
    subtitle: "Go-live activity",
    statusKey: "perf_team_status",
    historyKey: "perf_team_history",
    statusLabel: "Perf status",
    hasDate: true,
    dateKey: "per_live_date",
    dateLabel: "Per live date",
  },
};
