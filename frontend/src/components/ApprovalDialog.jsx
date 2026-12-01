import React, { useEffect, useMemo, useState } from "react";
import { APPROVAL_STATUS, WORKFLOWS, currentStage, nextStages, addActivity } from "../utils/workflows";
import { toastError, toastSuccess } from "../utils/toast";
import SendToField, { useSendTo } from "./SendToField";
import StageFields, { useStageFields } from "./StageFields";
import { SortableTh, useTableSort } from "./SortableHeader";


const WORKFLOW_KEY = "approval";

// Badge colour per approval stage.
function badgeClass(status) {
  switch (String(status ?? "").toLowerCase()) {
    case "approved":          return "bg-emerald-50 text-emerald-700 ring-emerald-200";
    case "live":              return "bg-green-100 text-green-800 ring-green-300";
    case "pending":           return "bg-amber-50 text-amber-700 ring-amber-200";
    case "sent for approval": return "bg-blue-50 text-blue-700 ring-blue-200";
    case "changes requested": return "bg-orange-50 text-orange-700 ring-orange-200";
    case "rejected":          return "bg-rose-50 text-rose-700 ring-rose-200";
    case "dropped":           return "bg-slate-100 text-slate-600 ring-slate-200";
    default:                  return "bg-slate-100 text-slate-500 ring-slate-200";
  }
}

const timestampLabel = (value) => {
  if (!value) return "—";
  const d = new Date(value);
  return Number.isNaN(d.getTime())
    ? value
    : d.toLocaleString("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
};

export default function ApprovalDialog({ campaign, user, workflowKey = WORKFLOW_KEY, onClose, onAddActivity }) {
  const roles = user?.roles ?? user?.role ?? [];
  const history = campaign?.[WORKFLOWS[workflowKey].historyKey] ?? [];
  // Click a column name to sort the activity list (unsorted = as saved).
  const historySort = useTableSort(history);
  const stage = campaign ? currentStage(campaign, workflowKey) : null;

  // Stages this user's role(s) may set from the current stage.
  const options = useMemo(
    () => (campaign ? nextStages(campaign, workflowKey, roles) : []),
    [campaign, workflowKey, roles]
  );

  const [status, setStatus] = useState("");
  const [comment, setComment] = useState("");
  const [error, setError] = useState(""); // form checks only; API results are shown as toasts
  const [saving, setSaving] = useState(false);

  const sendTo = useSendTo(campaign, workflowKey, status); // "Send to" person for "Sent for approval"
  const stageFields = useStageFields(campaign, workflowKey, status); // "Live": Live date + Video link

  // "Dropped" is never pre-selected: it must be chosen on purpose.
  const firstOption = options.find((o) => o !== APPROVAL_STATUS.DROPPED) ?? "";
  useEffect(() => { setStatus(firstOption); }, [options, firstOption]);
  useEffect(() => {
    const onKey = (e) => { if (e.key === "Escape" && !saving) onClose?.(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose, saving]);

  if (!campaign) return null;

  async function submit(e) {
    e.preventDefault();
    if (saving) return;
    setError("");
    if (!status) {
      setError("Choose a status.");
      return;
    }
    try {
      // Same rule check the server runs; shows the problem inline before any API call.
      // (also checks the stage fields, e.g. Live date + Video link for "Live")
      addActivity(campaign, workflowKey, { to: status, comment, user: user?.name || "User", roles, sent_to: sendTo.value, ...stageFields.values });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add activity."); // form check, no API call made
      return;
    }
    setSaving(true); // locks every field until the API answers
    try {
      await onAddActivity?.({
        status,
        comment: comment.trim(),
        ...(sendTo.needed ? { sent_to: Number(sendTo.value) } : {}),
        ...stageFields.values, // e.g. "Live": live_date + video_link — saved by the server with the step
      });
      setComment(""); // success → reset the form (status resets to the next stage)
      toastSuccess("Approval activity added successfully.");
    } catch (err) {
      toastError(err, "Approval activity could not be saved."); // failure → keep status and comment
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-[1000] flex items-center justify-center bg-slate-950/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`Approval history · ${campaign.influencer_name || "Influencer"}`}
      onMouseDown={(e) => { if (e.target === e.currentTarget && !saving) onClose?.(); }}
    >
      <div className="flex max-h-[88dvh] w-[min(640px,100%)] flex-col overflow-hidden rounded-[15px] border border-slate-200 bg-white shadow-[0_24px_80px_rgba(12,22,45,0.25)]">
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-5 py-4">
          <div>
            <h2 className="m-0 text-[15px] font-extrabold text-slate-800">Approval history · {campaign.influencer_name || "Influencer"}</h2>
            <p className="mt-1.5 flex items-center gap-1.5 text-[10px] text-slate-500">
              Current stage:
              <span className={`inline-block whitespace-nowrap rounded-md px-2 py-0.5 text-[9px] font-bold ring-1 ring-inset ${badgeClass(stage)}`}>{stage}</span>
            </p>
          </div>
          <button type="button" aria-label="Close dialog" disabled={saving} className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100 text-lg text-slate-500 hover:bg-slate-200 disabled:opacity-50" onClick={onClose}>×</button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4">
          {/* History */}
          <section className="mb-5">
            <h3 className="m-0 mb-2 text-[12px] font-bold text-slate-700">Approval activity</h3>
            <div className="max-h-[260px] overflow-auto rounded-lg border border-slate-200">
              <table className="w-full min-w-[600px] border-collapse text-left text-[10.5px]">
                <thead>
                  <tr className="bg-slate-50 text-[9px] font-bold uppercase tracking-wide text-slate-500">
                    <SortableTh sortKey="user" sort={historySort.sort} onToggle={historySort.toggle} className="px-3 py-2.5">User</SortableTh>
                    <SortableTh sortKey="comment" sort={historySort.sort} onToggle={historySort.toggle} className="px-3 py-2.5">Comment</SortableTh>
                    <SortableTh sortKey="status" sort={historySort.sort} onToggle={historySort.toggle} className="px-3 py-2.5">Approval status</SortableTh>
                    <SortableTh sortKey="sent_to" sort={historySort.sort} onToggle={historySort.toggle} className="px-3 py-2.5">Sent to</SortableTh>
                    <SortableTh sortKey="created_at" sort={historySort.sort} onToggle={historySort.toggle} className="px-3 py-2.5">Created at</SortableTh>
                  </tr>
                </thead>
                <tbody>
                  {history.length === 0 ? (
                    <tr><td colSpan={5} className="px-3 py-4 text-center text-slate-400">No activity yet.</td></tr>
                  ) : historySort.sortedRows.map((h, i) => (
                    <tr key={i} className="border-t border-slate-100 align-top text-slate-600">
                      <td className="px-3 py-2.5">{h.user || "—"}</td>
                      <td className="max-w-[220px] whitespace-normal px-3 py-2.5">{h.comment || "—"}</td>
                      <td className="px-3 py-2.5">
                        <span className={`inline-block whitespace-nowrap rounded-md px-2 py-0.5 text-[9px] font-bold ring-1 ring-inset ${badgeClass(h.status)}`}>{h.status || "—"}</span>
                      </td>
                      <td className="px-3 py-2.5">{h.sent_to || "—"}</td>
                      <td className="px-3 py-2.5">{timestampLabel(h.created_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Add activity */}
          <form onSubmit={submit} aria-busy={saving}>
           <fieldset className="form-lock" disabled={saving}>
            <h3 className="m-0 mb-2 text-[12px] font-bold text-slate-700">Add approval activity</h3>
            {options.length === 0 ? (
              <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-3 text-[11px] text-slate-500">
                No approval actions available for your role at this stage.
              </div>
            ) : (
              <>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="flex flex-col gap-1.5">
                    <span className="text-[10px] font-bold text-slate-600">User</span>
                    <input readOnly value={user?.name || "User"} className="h-[38px] rounded-lg border border-slate-200 bg-slate-50 px-3 text-[11px] text-slate-500" />
                  </label>
                  <label className="flex flex-col gap-1.5">
                    <span className="text-[10px] font-bold text-slate-600">Approval status</span>
                    <select value={status} onChange={(e) => { setStatus(e.target.value); setError(""); }} className="h-[38px] rounded-lg border border-slate-200 bg-white px-3 text-[11px] text-slate-700 outline-none focus:border-brand-500 focus:ring-4 focus:ring-brand-500/10">
                      {!firstOption && <option value="">Choose a status</option>}
                      {options.map((o) => <option key={o} value={o}>{o}</option>)}
                    </select>
                  </label>
                  <SendToField sendTo={sendTo} />
                  <StageFields stageFields={stageFields} onChange={() => setError("")} />
                </div>
                <label className="mt-3 flex flex-col gap-1.5">
                  <span className="text-[10px] font-bold text-slate-600">Comment <span className="text-rose-500">*</span></span>
                  <textarea
                    value={comment}
                    onChange={(e) => { setComment(e.target.value); setError(""); }}
                    rows={3}
                    required
                    placeholder="Add a comment for this activity"
                    className="w-full resize-y rounded-lg border border-slate-200 bg-white px-3 py-2 text-[11px] text-slate-700 outline-none focus:border-brand-500 focus:ring-4 focus:ring-brand-500/10"
                  />
                </label>
                {error && <div className="mt-1.5 text-[10px] font-semibold text-rose-600" role="alert">{error}</div>}
              </>
            )}
            <div className="mt-4 flex justify-end gap-2 border-t border-slate-100 pt-4">
              <button type="button" className="h-[36px] rounded-lg border border-slate-200 bg-white px-4 text-[10px] font-bold text-slate-600 hover:bg-slate-50" onClick={onClose}>Done</button>
              {options.length > 0 && (
                <button type="submit" className="h-[36px] rounded-lg border border-brand-600 bg-brand-600 px-4 text-[10px] font-bold text-white hover:brightness-95">{saving ? "Saving…" : "Add activity"}</button>
              )}
            </div>
           </fieldset>
          </form>
        </div>
      </div>
    </div>
  );
}
