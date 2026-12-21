import React, { useEffect, useMemo, useState } from "react";
import {
  APPROVAL_STATUS, WORKFLOWS, nextStages, checkApprovalActivity, approvalLabel, currentApprovalStage, canGoLive,
} from "../utils/workflows";
import { toastError, toastSuccess } from "../utils/toast";
import SendToField, { useSendTo } from "./SendToField";
import StageFields, { useStageFields } from "./StageFields";
import HistoryTimeline from "./HistoryTimeline";
import { ChangesRequestedHint, ConfirmDropDialog } from "./DropSafety";


const WORKFLOW_KEY = "approval";

// Badge colour per approval / post status.
function badgeClass(status) {
  switch (String(status ?? "").toLowerCase()) {
    case "approved":          return "bg-emerald-50 text-emerald-700 ring-emerald-200";
    case "live":              return "bg-green-100 text-green-800 ring-green-300";
    case "pending":           return "bg-amber-50 text-amber-700 ring-amber-200";
    case "sent for approval": return "bg-blue-50 text-blue-700 ring-blue-200";
    case "changes requested": return "bg-orange-50 text-orange-700 ring-orange-200";
    case "dropped":           return "bg-slate-100 text-slate-600 ring-slate-200";
    default:                  return "bg-slate-100 text-slate-500 ring-slate-200";
  }
}

// A history row shows only its stage next to the status; the comment is shown under it.
const historyDetails = (entry) => [["Stage", entry.stage || "Old flow"]];

export default function ApprovalDialog({ campaign, user, workflowKey = WORKFLOW_KEY, onClose, onAddActivity }) {
  const roles = user?.roles ?? user?.role ?? [];
  const history = campaign?.[WORKFLOWS[workflowKey].historyKey] ?? [];

  // Statuses this user's role(s) may set from the current stage · status.
  const options = useMemo(
    () => (campaign ? nextStages(campaign, workflowKey, roles) : []),
    [campaign, workflowKey, roles]
  );

  const [status, setStatus] = useState("");
  const [comment, setComment] = useState("");
  const [error, setError] = useState(""); // form checks only; API results are shown as toasts
  const [saving, setSaving] = useState(false);
  const [confirmingDrop, setConfirmingDrop] = useState(false);
  const dropping = status === APPROVAL_STATUS.DROPPED;

  const sendTo = useSendTo(campaign, workflowKey, status); // "Send to" person for "Sent for approval"
  const stageFields = useStageFields(campaign, status); // the stage's fees / links, on "Sent for approval"

  // "Dropped" is never pre-selected: it must be chosen on purpose.
  const firstOption = options.find((o) => o !== APPROVAL_STATUS.DROPPED) ?? "";
  useEffect(() => { setStatus(firstOption); }, [options, firstOption]);
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== "Escape") return;
      if (confirmingDrop) setConfirmingDrop(false);
      else if (!saving) onClose?.();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose, saving, confirmingDrop]);

  if (!campaign) return null;

  async function submit(e) {
    e?.preventDefault();
    if (saving) return;
    setError("");
    if (!status) {
      setError("Choose a status.");
      return;
    }
    try {
      // Same rule check the server runs; shows the problem inline before any API call.
      checkApprovalActivity(campaign, { to: status, comment, roles, sent_to: sendTo.value, values: stageFields.values });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add activity."); // form check, no API call made
      return;
    }
    if (dropping && !confirmingDrop) {
      setConfirmingDrop(true);
      return;
    }
    setConfirmingDrop(false);
    setSaving(true); // locks every field until the API answers
    try {
      await onAddActivity?.({
        status,
        comment: comment.trim(),
        ...(sendTo.needed ? { sent_to: Number(sendTo.value) } : {}),
        ...stageFields.values, // e.g. Negotiation: post_fees — saved by the server with the step
      });
      setComment(""); // success → reset the form (status resets to the next option)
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
      <div className="flex max-h-[88dvh] w-[min(680px,100%)] flex-col overflow-hidden rounded-[15px] border border-slate-200 bg-white shadow-[0_24px_80px_rgba(12,22,45,0.25)]">
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-5 py-4">
          <div>
            <h2 className="m-0 text-[15px] font-extrabold text-slate-800">Approval history · {campaign.influencer_name || "Influencer"}</h2>
            <p className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[10px] text-slate-500">
              Current stage:
              <span className="inline-block whitespace-nowrap rounded-md bg-slate-100 px-2 py-0.5 text-[9px] font-bold text-slate-700 ring-1 ring-inset ring-slate-200">{currentApprovalStage(campaign)}</span>
              <span className={`inline-block whitespace-nowrap rounded-md px-2 py-0.5 text-[9px] font-bold ring-1 ring-inset ${badgeClass(campaign.approval_status)}`}>{campaign.approval_status}</span>
            </p>
          </div>
          <button type="button" aria-label="Close dialog" disabled={saving} className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100 text-lg text-slate-500 hover:bg-slate-200 disabled:opacity-50" onClick={onClose}>×</button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4">
          {/* History */}
          <section className="mb-5">
            <h3 className="m-0 mb-2 text-[12px] font-bold text-slate-700">Approval activity</h3>
            <HistoryTimeline entries={history} detailsOf={historyDetails} />
          </section>

          {/* Add activity */}
          <form onSubmit={submit} aria-busy={saving}>
           <fieldset className="form-lock" disabled={saving}>
            <h3 className="m-0 mb-2 text-[12px] font-bold text-slate-700">Add approval activity · {approvalLabel(campaign)}</h3>
            {options.length === 0 ? (
              <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-3 text-[11px] text-slate-500">
                {canGoLive(campaign)
                  ? "The draft is approved. Add each post's live date and video link in Edit Campaign."
                  : "No approval actions available for your role at this stage."}
              </div>
            ) : (
              <>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="flex flex-col gap-1.5">
                    <span className="text-[10px] font-bold text-slate-600">User</span>
                    <input readOnly value={user?.name || "User"} className="h-[34px] rounded-lg border border-slate-200 bg-slate-50 px-3 text-[11px] text-slate-500" />
                  </label>
                  <label className="flex flex-col gap-1.5">
                    <span className="text-[10px] font-bold text-slate-600">Approval status</span>
                    <select value={status} onChange={(e) => { setStatus(e.target.value); setError(""); }} className="h-[34px] rounded-lg border border-slate-200 bg-white px-3 text-[11px] text-slate-700 outline-none focus:border-brand-500 focus:ring-4 focus:ring-brand-500/10">
                      {!firstOption && <option value="">Choose a status</option>}
                      {options.map((o) => <option key={o} value={o}>{o}</option>)}
                    </select>
                  </label>
                  <SendToField sendTo={sendTo} />
                  <StageFields stageFields={stageFields} onChange={() => setError("")} />
                  {dropping && options.includes(APPROVAL_STATUS.CHANGES_REQUESTED) && <ChangesRequestedHint sendsBackTo="the POC" />}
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
              <button type="button" className="h-[32px] rounded-lg border border-slate-200 bg-white px-4 text-[10px] font-bold text-slate-600 hover:bg-slate-50" onClick={onClose}>Done</button>
              {options.length > 0 && (
                <button type="submit" className="h-[32px] rounded-lg border border-brand-600 bg-brand-600 px-4 text-[10px] font-bold text-white hover:brightness-95">{saving ? "Saving…" : "Add activity"}</button>
              )}
            </div>
           </fieldset>
          </form>
          {confirmingDrop && (
            <ConfirmDropDialog itemName="campaign" onConfirm={() => submit()} onCancel={() => setConfirmingDrop(false)} />
          )}
        </div>
      </div>
    </div>
  );
}
