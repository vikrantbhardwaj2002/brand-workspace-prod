import React, { useEffect, useMemo, useState } from "react";
import { getUsersWithRoles } from "../utils/api";
import { WORKFLOWS, sendToOptions, sendToRoles } from "../utils/workflows";

// "Send to" for stages with `fields: ["sent_to"]` in workflows.js (e.g. "Sent for approval").
// Who can be picked comes from workflows.js: people with one of that stage's `by` roles.
//
//   const sendTo = useSendTo(campaign, workflowKey, status);
//   <SendToField sendTo={sendTo} />            renders nothing when the stage needs no "Send to"
//   sendTo.needed / sendTo.value (user id)     → send as activity.sent_to
export function useSendTo(campaign, workflowKey, status) {
  const [users, setUsers] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [value, setValue] = useState("");

  const needed = Boolean(sendToRoles(workflowKey, status));
  const roles = sendToRoles(workflowKey, status) ?? [];
  const choices = useMemo(() => sendToOptions(users ?? [], workflowKey, status), [users, workflowKey, status]);

  // Load the people list the first time a "Send to" stage is chosen.
  useEffect(() => {
    if (!needed || users) return undefined;
    let active = true;
    getUsersWithRoles()
      .then((rows) => { if (active) setUsers(Array.isArray(rows) ? rows : []); })
      .catch(() => { if (active) setLoadError("People could not be loaded. Close and open the dialog again."); });
    return () => { active = false; };
  }, [needed, users]);

  // Pre-select the person it was last sent to (e.g. re-sending after "Changes Requested").
  const sentToKey = WORKFLOWS[workflowKey]?.sentToKey;
  const previousId = sentToKey ? campaign?.[`${sentToKey}_id`] : null;
  useEffect(() => {
    setValue(choices.some((u) => u.user_id === previousId) ? String(previousId) : "");
  }, [choices, previousId]);

  return { needed, roles, choices, value, setValue, loading: needed && !users && !loadError, loadError };
}

const prettyRole = (role) => role.replace(/_/g, " ");

export default function SendToField({ sendTo }) {
  if (!sendTo.needed) return null;
  const { choices, value, setValue, loading, loadError, roles } = sendTo;
  return (
    <label className="flex flex-col gap-1.5 sm:col-span-2">
      <span className="text-[10px] font-bold text-slate-600">
        Send to <span className="text-rose-500">*</span>
        <span className="ml-1 font-medium text-slate-400">({roles.map(prettyRole).join(", ")})</span>
      </span>
      <select
        value={value}
        onChange={(e) => setValue(e.target.value)}
        required
        disabled={loading || Boolean(loadError) || choices.length === 0}
        className="h-[34px] rounded-lg border border-slate-200 bg-white px-3 text-[11px] text-slate-700 outline-none focus:border-brand-500 focus:ring-4 focus:ring-brand-500/10 disabled:bg-slate-50 disabled:text-slate-400"
      >
        <option value="">
          {loading ? "Loading people…" : choices.length ? "Choose a person" : "No one has this role yet"}
        </option>
        {choices.map((u) => <option key={u.user_id} value={u.user_id}>{u.name}</option>)}
      </select>
      {loadError && <span className="text-[10px] font-semibold text-rose-600">{loadError}</span>}
    </label>
  );
}
