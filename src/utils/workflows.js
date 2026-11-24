// workflows.js — all 3 status workflows in one place.
//
// HOW TO READ A FLOW
//   "Current stage": { by: [roles who can act here], next: [statuses they can choose] }
//   - A stage with no `by` / `next` is final (nothing can be chosen).
//   - `admin` can act at every stage (gets the same `next` options).
//   - A user with several roles can act wherever ANY of their roles is listed.
//   - `sendTo: true` on a stage: whoever moves the campaign INTO that stage must pick a person
//     ("Send to") who has one of that stage's `by` roles. The choice is saved on the history row
//     and in the campaign column named by the workflow's `sentToKey`.

export const ADMIN_ROLE = "admin";

export const WORKFLOWS = {

  approval: {
    statusKey:  "approval_status",
    historyKey: "approval_history",
    sentToKey:  "approval_sent_to",          // influencer lead it was last sent to
    default:    "Pending",
    FLOW: {
      "Pending":           { by: ["influencer"],      next: ["Sent for approval", "Dropped"] },
      "Sent for approval": { by: ["influencer_lead"], next: ["Approved", "Changes Requested", "Rejected", "Dropped"], sendTo: true },
      "Changes Requested": { by: ["influencer"],      next: ["Sent for approval", "Dropped"] },
      "Approved":  {},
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
      "Sent for approval": { by: ["editor_lead"], next: ["Closed", "Changes Requested", "WIP", "Dropped"], sendTo: true },
      "Changes Requested": { by: ["editor"],      next: ["WIP", "Dropped"] },
      "Closed":  {},
      "Dropped": {},
    },
  },

  perf: {
    statusKey:   "perf_team_status",
    historyKey:  "perf_team_history",
    default:     "Pending",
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

// Statuses THIS user can choose next (empty list = no actions for their role).
export const nextStages = (c, key, roles) => {
  const step = WORKFLOWS[key].FLOW[currentStage(c, key)] ?? {};
  const userRoles = toRoles(roles);
  const canAct = userRoles.includes(ADMIN_ROLE) || (step.by ?? []).some((r) => userRoles.includes(r));
  return canAct ? [...(step.next ?? [])] : [];
};

export const canTransition = (c, key, to, roles) => nextStages(c, key, roles).includes(to);

// Roles the "Send to" person must have when moving to `to`, or null when that stage needs no "Send to".
export const sendToRoles = (key, to) => {
  const stage = WORKFLOWS[key]?.FLOW[to];
  return stage?.sendTo ? [...(stage.by ?? [])] : null;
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
  if (sendToRoles(key, to) && !sent_to)       throw new Error("Choose whom to send it to");
  if (to === "Approved" && c[wf.historyKey]?.some((h) => h.status === "Approved"))
                                        throw new Error("Already approved once");

  const entry = { user, comment: comment.trim(), status: to, created_at: new Date().toISOString() };
  (wf.extraFields ?? []).forEach((f) => { entry[f] = extra[f]; });

  const updates = { [wf.statusKey]: to, [wf.historyKey]: [...(c[wf.historyKey] ?? []), entry] };
  (wf.extraFields ?? []).forEach((f) => { if (extra[f] !== undefined) updates[f] = extra[f]; });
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
