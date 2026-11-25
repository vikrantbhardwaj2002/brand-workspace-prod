export const ADMIN_ROLE = "admin";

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
  },

  editor: {
    statusKey:   "editor_status",
    historyKey:  "editor_status_history",
    sentToKey:   "editor_approval_sent_to",  // editor lead it was last sent to (not editor_assigned_to)
    default:     "Pending",
    extraFields: ["editor_output_url"],     // captured with every editor-status activity
    FLOW: {
      "Pending":           { by: ["editor"],      next: ["WIP", "Dropped"] },
      "WIP":               { by: ["editor"],      next: ["Sent for approval", "Dropped"] },
      "Sent for approval": { by: ["editor_lead"], next: ["Closed", "Changes Requested", "WIP", "Dropped"], fields: ["sent_to"] },
      "Changes Requested": { by: ["editor"],      next: ["WIP", "Dropped"] },
      "Closed":  {},
      "Dropped": {},
    },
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
    extraFields: ["per_live_date", "ads_name"],     // also captures a date and the Ads Name
    FLOW: {
      "Pending":  { by: ["perf_team"], next: ["Live", "Rejected", "Dropped"] },
      "Live":     { by: ["perf_team"], next: ["Dropped"] },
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

// Label to show instead of the status while a workflow is not open, "" when it is open:
// "Waiting for editing" while the other workflow can still reach the opening status,
// "Not applicable" once it ended somewhere else (e.g. editor Dropped → perf never starts).
export const lockedLabel = (c, key) => {
  const gate = WORKFLOWS[key]?.opensWhen;
  if (!gate || isWorkflowOpen(c, key)) return "";
  const gateStep = WORKFLOWS[gate.workflow].FLOW[currentStage(c, gate.workflow)] ?? {};
  return gateStep.next?.length ? gate.waitingLabel : "Not applicable";
};

// Workflows that start when workflow `key` moves to `to` (editor → Closed starts perf).
export const workflowsOpenedBy = (key, to) =>
  Object.keys(WORKFLOWS).filter((k) => WORKFLOWS[k].opensWhen?.workflow === key && WORKFLOWS[k].opensWhen.status === to);

// A stage with no `next` is final: nothing more can change (e.g. perf Dropped).
export const isFinalStage = (c, key) => {
  const stage = currentStage(c, key);
  return Boolean(stage) && !(WORKFLOWS[key].FLOW[stage]?.next?.length);
};

// Statuses THIS user can choose next (empty list = no actions for their role).
export const nextStages = (c, key, roles) => {
  if (!isWorkflowOpen(c, key)) return [];
  const step = WORKFLOWS[key].FLOW[currentStage(c, key)] ?? {};
  const userRoles = toRoles(roles);
  const canAct = userRoles.includes(ADMIN_ROLE) || (step.by ?? []).some((r) => userRoles.includes(r));
  return canAct ? [...(step.next ?? [])] : [];
};

export const canTransition = (c, key, to, roles) => nextStages(c, key, roles).includes(to);

// The stage field that means "Send to" (a person, not a campaign column).
export const SEND_TO_FIELD = "sent_to";

// Labels for stage `fields` (used in error messages and by the dialog inputs).
export const FIELD_LABELS = { sent_to: "Send to", live_date: "Live date", video_link: "Video link" };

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
export const APPROVED_STAGES = ["Approved", "Live"];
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
    { key: "pending",         label: "To do",             statuses: ["Pending", "Changes Requested"], tip: "Editor status is Pending or Changes Requested: not started, or sent back." },
    { key: "wip",             label: "In progress",       statuses: ["WIP"],                          tip: "WIP: the editor is working on it." },
    { key: "with_lead",       label: "Sent for approval", statuses: ["Sent for approval"],            tip: "Sent to the editor lead for approval." },
    { key: "closed",          label: "Completed",         statuses: ["Closed"],                       tip: "Closed: editing is done." },
    { key: "dropped",         label: "Dropped",           statuses: ["Dropped"],                      tip: "Editing was dropped." },
  ],
};

// Group key a campaign falls in for a workflow, e.g. statusGroup(c, "approval") → "with_poc".
export const statusGroup = (c, key) => {
  const stage = currentStage(c, key);
  return STATUS_GROUPS[key]?.find((g) => g.statuses.includes(stage))?.key ?? null;
};

export const isLive = (c) => currentStage(c, "approval") === "Live";
export const isAdsLive = (c) => currentStage(c, "perf") === "Live";
// "In approval pipeline": still moving through approval (With POC + Sent for approval).
export const IN_APPROVAL_PIPELINE = ["Pending", "Changes Requested", "Sent for approval"];
export const inApprovalPipeline = (c) => IN_APPROVAL_PIPELINE.includes(currentStage(c, "approval"));

// A step that sends the work back to the doer, per workflow (counted as "Sent back").
// Editor: Changes Requested, or the editor lead moving Sent for approval → WIP. Perf: Rejected.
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
  if (to === "Approved" && c[wf.historyKey]?.some((h) => h.status === "Approved"))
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
